import { verify } from '@octokit/webhooks-methods';
import { z } from 'zod';
import type { Firestore } from 'firebase-admin/firestore';
import {
  evaluateTicketCi,
  ticketForBranch,
  transitionTicket,
} from '@shared/flow';
import { adminDb } from '@/lib/server/admin';
import { route } from '@/lib/server/route';
import { dispatch } from '@/lib/server/runs';

/** The fields Kancode reads from GitHub's webhook payloads. */
const Payload = z.object({
  action: z.string().optional(),
  repository: z.object({ full_name: z.string() }).optional(),
  check_suite: z
    .object({ head_branch: z.string().nullable(), head_sha: z.string() })
    .optional(),
  check_run: z
    .object({
      head_sha: z.string(),
      check_suite: z.object({ head_branch: z.string().nullable() }).optional(),
    })
    .optional(),
  branches: z.array(z.object({ name: z.string() })).optional(),
  sha: z.string().optional(),
  state: z.string().optional(),
  pull_request: z
    .object({
      number: z.number(),
      merged: z.boolean().nullable(),
      head: z.object({ ref: z.string() }),
    })
    .optional(),
});
type Payload = z.infer<typeof Payload>;

interface CiTarget {
  branch: string;
  sha?: string;
}

/** Branches whose CI result this event reports. */
function ciTargets(event: string | null, payload: Payload): CiTarget[] {
  if (payload.action === 'completed') {
    if (event === 'check_suite' && payload.check_suite?.head_branch) {
      const suite = payload.check_suite;
      return [{ branch: suite.head_branch ?? '', sha: suite.head_sha }];
    }
    const branch = payload.check_run?.check_suite?.head_branch;
    if (event === 'check_run' && branch) {
      return [{ branch, sha: payload.check_run?.head_sha }];
    }
  }
  if (event === 'status' && payload.state !== 'pending') {
    return (payload.branches ?? []).map(b => ({
      branch: b.name,
      sha: payload.sha,
    }));
  }
  return [];
}

/** A PR closed on GitHub: merged → Done, closed in review → Backlog. */
async function onPullRequestClosed(
  db: Firestore,
  repo: string,
  pr: NonNullable<Payload['pull_request']>
) {
  const ticketId = await ticketForBranch(db, repo, pr.head.ref);
  if (!ticketId) return;
  const ticket = await db.collection('tickets').doc(ticketId).get();
  const status = ticket.get('status') as string;
  if (pr.merged && status !== 'done') {
    await transitionTicket(
      db,
      ticketId,
      { status: 'done' },
      `PR #${pr.number} mergetty GitHubissa.`
    );
  } else if (!pr.merged && status === 'review') {
    await transitionTicket(
      db,
      ticketId,
      { status: 'backlog' },
      `PR #${pr.number} suljettiin ilman mergeä.`
    );
  }
}

async function verifySignature(request: Request, body: string) {
  const secret = process.env.GITHUB_WEBHOOK_SECRET ?? '';
  const signature = request.headers.get('x-hub-signature-256') ?? '';
  if (!secret || !signature) return false;
  return verify(secret, body, signature).catch(() => false);
}

/** GitHub App webhooks: CI results and PR state drive the ticket. */
export const POST = route({ auth: false }, async ({ request }) => {
  const body = await request.text();
  if (!(await verifySignature(request, body))) {
    return new Response('Bad signature', { status: 401 });
  }
  const parsed = Payload.safeParse(JSON.parse(body));
  if (!parsed.success) return new Response('ignored');
  const payload = parsed.data;
  const repo = payload.repository?.full_name;
  if (!repo) return new Response('ok');
  const event = request.headers.get('x-github-event');
  const db = adminDb();

  if (event === 'pull_request' && payload.action === 'closed') {
    if (payload.pull_request) {
      await onPullRequestClosed(db, repo, payload.pull_request);
    }
    return new Response('ok');
  }

  for (const target of ciTargets(event, payload)) {
    if (!target.branch.startsWith('kancode/')) continue;
    // One ticket at a time: an evaluation can merge a PR or start a fix
    // run, and two of them must not race on the same ticket.
    // react-doctor-disable-next-line react-doctor/async-await-in-loop
    const ticketId = await ticketForBranch(db, repo, target.branch);
    if (!ticketId) continue;
    try {
      await evaluateTicketCi(db, ticketId, {
        sha: target.sha,
        noCiGrace: true,
      });
    } catch (error) {
      // One failing ticket must not stop the others or the dispatch below.
      console.error('CI evaluation failed', error);
    }
  }
  await dispatch();
  return new Response('ok');
});
