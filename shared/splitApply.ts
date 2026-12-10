import type { Firestore } from 'firebase-admin/firestore';
import { addComment, enqueueRun, transitionTicket } from './flow.ts';
import { dispatchQueuedRuns } from './dispatch.ts';
import { createRunnerStarter, runnerDeploymentEnv } from './jobs.ts';
import type { Env } from './llm.ts';
import {
  splitChainImplementContext,
  splitSharedBranchForParent,
} from './splitChain.ts';
import { docOf } from './firestore.ts';
import type { Ticket, TicketDraft } from './types.ts';
import { newTicket } from './types.ts';

const MAX_PARTS = 8;
const MIN_PARTS = 2;

/** Normalizes agent or UI split proposals. */
export function normalizeSplitParts(
  parts: TicketDraft[] | undefined
): TicketDraft[] {
  if (!parts?.length) return [];
  return parts
    .map(part => ({
      title: part.title.trim().slice(0, 300),
      description: part.description.trim().slice(0, 20000),
      priority: part.priority,
    }))
    .filter(part => part.title.length > 0)
    .slice(0, MAX_PARTS);
}

export function shouldAutoSplitParts(parts: TicketDraft[]): boolean {
  return parts.length >= MIN_PARTS;
}

/** Parent ticket may receive an agent-proposed split during risk assessment. */
export function mayProposeAutoSplit(
  ticket: Pick<Ticket, 'splitFromTicketId' | 'splitIntoTicketIds'>
): boolean {
  return (
    !ticket.splitFromTicketId?.trim() &&
    (ticket.splitIntoTicketIds?.length ?? 0) === 0
  );
}

/**
 * Creates split-chain parts, moves the parent to backlog, and queues the
 * first part. Caller should already have stored risk on the parent when needed.
 */
export async function createSplitChain(
  db: Firestore,
  parentId: string,
  rawParts: TicketDraft[],
  options: { note?: string; env?: Env } = {}
): Promise<{ partIds: string[]; queuedRunId: string | null }> {
  const env = options.env ?? process.env;
  const parts = normalizeSplitParts(rawParts);
  if (!shouldAutoSplitParts(parts)) {
    throw new Error('Vähintään kaksi osaa pilkkoon.');
  }
  const parentSnap = await db.collection('tickets').doc(parentId).get();
  if (!parentSnap.exists) throw new Error('Päätikettiä ei löydy.');
  const parent = docOf<Ticket>(parentSnap);
  const parentTitle = parent.title;
  const projectId = parent.projectId;

  const now = Date.now();
  const sharedBranch = splitSharedBranchForParent(parent);
  const batch = db.batch();
  let previousId: string | null = null;
  const refs = parts.map((draft, index) => {
    const ref = db.collection('tickets').doc();
    const doc = newTicket(
      {
        projectId,
        title: draft.title,
        description: `${draft.description}\n\n_Osa tikettiä: ${parentTitle}_`,
        priority: draft.priority,
        status: 'todo',
      },
      now + index
    );
    batch.set(ref, {
      ...doc,
      splitFromTicketId: parentId,
      branch: sharedBranch,
      // The chain finishes where the parent was sent.
      ...(parent.runnerTarget ? { runnerTarget: parent.runnerTarget } : {}),
      ...(previousId ? { blockedBy: [previousId] } : {}),
    });
    previousId = ref.id;
    return ref;
  });
  const partIds = refs.map(ref => ref.id);
  batch.update(db.collection('tickets').doc(parentId), {
    splitIntoTicketIds: partIds,
    splitSharedBranch: sharedBranch,
    branch: sharedBranch,
    splitProposal: null,
    updatedAt: now,
  });
  await batch.commit();

  await transitionTicket(
    db,
    parentId,
    { status: 'backlog', currentRunId: null },
    'Pilkottu osiin riskiarvion perusteella; ajetaan osat järjestyksessä.'
  );
  await addComment(
    db,
    parentId,
    'system',
    `Pilkottu ${refs.length} tikettiin (automaattinen ehdotus):\n\n${parts
      .map(t => `- ${t.title}`)
      .join('\n')}`
  );

  const first = refs[0];
  const firstPart = parts[0];
  if (!first || !firstPart) return { partIds, queuedRunId: null };
  const deploymentEnv = runnerDeploymentEnv(env);
  const runId = await enqueueRun(db, first.id, 'implement', {
    riskApproved: true,
    countsAttempt: false,
    context: splitChainImplementContext(
      parent,
      firstPart,
      1,
      parts.length,
      options.note
    ),
  });
  await dispatchQueuedRuns(
    db,
    createRunnerStarter(deploymentEnv),
    deploymentEnv
  );
  return { partIds, queuedRunId: runId };
}
