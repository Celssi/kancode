import { verify } from '@octokit/webhooks-methods';
import { addComment, evaluateTicketCi, ticketForBranch } from '@shared/flow';
import { adminDb } from '@/lib/server/admin';
import { dispatch } from '@/lib/server/runs';

interface Payload {
  action?: string;
  repository?: { full_name: string };
  check_suite?: { head_branch: string | null; head_sha: string };
  check_run?: {
    head_sha: string;
    check_suite?: { head_branch: string | null };
  };
  branches?: { name: string }[];
  sha?: string;
  state?: string;
  pull_request?: {
    number: number;
    merged: boolean;
    head: { ref: string };
  };
}

/** GitHub App webhooks: CI results and PR state drive the ticket. */
export async function POST(request: Request) {
  const secret = process.env.GITHUB_WEBHOOK_SECRET ?? '';
  const body = await request.text();
  const signature = request.headers.get('x-hub-signature-256') ?? '';
  const valid =
    Boolean(secret && signature) &&
    (await verify(secret, body, signature).catch(() => false));
  if (!valid) {
    return new Response('Bad signature', { status: 401 });
  }
  const event = request.headers.get('x-github-event');
  const payload = JSON.parse(body) as Payload;
  const repo = payload.repository?.full_name;
  if (!repo) return new Response('ok');
  const db = adminDb();

  const targets: { branch: string; sha?: string }[] = [];
  if (event === 'check_suite' && payload.action === 'completed') {
    const suite = payload.check_suite!;
    if (suite.head_branch)
      targets.push({ branch: suite.head_branch, sha: suite.head_sha });
  } else if (event === 'check_run' && payload.action === 'completed') {
    const run = payload.check_run!;
    const branch = run.check_suite?.head_branch;
    if (branch) targets.push({ branch, sha: run.head_sha });
  } else if (event === 'status' && payload.state !== 'pending') {
    for (const branch of payload.branches ?? []) {
      targets.push({ branch: branch.name, sha: payload.sha });
    }
  } else if (event === 'pull_request' && payload.action === 'closed') {
    const pr = payload.pull_request!;
    const ticketId = await ticketForBranch(db, repo, pr.head.ref);
    if (ticketId) {
      const ref = db.collection('tickets').doc(ticketId);
      const status = (await ref.get()).get('status');
      if (pr.merged && status !== 'done') {
        await ref.update({ status: 'done', updatedAt: Date.now() });
        await addComment(
          db,
          ticketId,
          'system',
          `PR #${pr.number} mergetty GitHubissa.`
        );
      } else if (!pr.merged && status === 'review') {
        await ref.update({ status: 'backlog', updatedAt: Date.now() });
        await addComment(
          db,
          ticketId,
          'system',
          `PR #${pr.number} suljettiin ilman mergeä.`
        );
      }
    }
    return new Response('ok');
  }

  for (const target of targets) {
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
      console.error('CI evaluation failed', error);
    }
  }
  await dispatch();
  return new Response('ok');
}
