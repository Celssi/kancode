import { addComment, transitionTicket } from '../../shared/flow.ts';
import {
  createSplitChain,
  mayProposeAutoSplit,
  normalizeSplitParts,
  shouldAutoSplitParts,
} from '../../shared/splitApply.ts';
import { splitChainRiskScope } from '../../shared/splitChain.ts';
import { loadSplitChainContext } from '../../shared/splitChainContext.ts';
import {
  needsApproval,
  RISK_LABEL,
  type Project,
  type TestGateHold,
  type Ticket,
  type TicketRisk,
} from '../../shared/types.ts';
import type { ReferenceCheckout } from '../../shared/referenceRepos.ts';
import {
  assessRunDiff,
  settleTestGateHold,
  testGateLogLine,
} from '../../shared/testGate.ts';
import { db } from './config.ts';
import type { EventLog } from './events.ts';
import {
  finishRun,
  transitionOwnTicket,
  type RunContext,
} from './lifecycle.ts';
import { noteTestGateOnPull } from './pullRequest.ts';
import type { RepoSession } from './repo.ts';
import { riskPrompt } from './risk.ts';
import type { AgentSession } from './session.ts';

/**
 * The fix_ci diff against the run's starting commit. A clean run keeps an
 * earlier hold; a run that touched tests records a new one. The ticket is
 * still in progress here, so CI cannot merge before the hold is saved.
 */
export async function fixCiGate(
  repo: RepoSession,
  baseSha: string,
  ticket: Ticket,
  log: EventLog
): Promise<{ stored: TestGateHold | null; tripped: boolean }> {
  const assessment = assessRunDiff({
    kind: 'fix_ci',
    ...(await repo.diffSince(baseSha)),
  });
  if (assessment.hold) {
    log.add('status', testGateLogLine(assessment).slice(0, 500));
  }
  return {
    stored: settleTestGateHold(ticket.testGateHold, assessment),
    tripped: assessment.hold,
  };
}

/** The agent asked a question: save the work and wait for the answer. */
export async function askUser(
  ctx: RunContext,
  repo: RepoSession,
  ticket: Ticket,
  project: Project,
  question: string,
  baseSha: string | null = null
) {
  if (
    await repo.commitAll(`WIP: ${ticket.title}\n\nKancode ticket ${ticket.id}`)
  ) {
    await repo.push();
  }
  // A fix_ci pause can already have weakened tests. Record that before the
  // ticket leaves in_progress, or the next green CI would merge it.
  const gate = baseSha ? await fixCiGate(repo, baseSha, ticket, ctx.log) : null;
  if (gate?.tripped && gate.stored && ticket.prNumber) {
    await noteTestGateOnPull(
      project,
      ticket.prNumber,
      gate.stored.reason,
      ctx.log
    );
  }
  await addComment(db, ticket.id, 'agent', question);
  await transitionOwnTicket(
    ctx,
    {
      status: 'needs_input',
      ...(gate ? { testGateHold: gate.stored } : {}),
    },
    gate?.tripped && gate.stored ? gate.stored.reason : undefined
  );
  await finishRun(ctx, {
    status: 'needs_input',
    phase: 'done',
    summary: question,
  });
}

/**
 * Assesses the ticket's risk before any code is written. Returns the plan
 * to implement, or null when the run stopped (a question, or the owner's
 * approval is needed).
 */
export async function assess(
  ctx: RunContext,
  repo: RepoSession,
  session: AgentSession,
  loaded: { ticket: Ticket; project: Project },
  chain: Awaited<ReturnType<typeof loadSplitChainContext>>,
  branch: string,
  images: string[],
  skippedImages: number,
  references: ReferenceCheckout[]
): Promise<string | null> {
  await ctx.runRef.update({ activity: 'risk_assessment' });
  await ctx.log.phase('planning', 'Arvioidaan riskit');
  try {
    return await assessOutcome(
      ctx,
      repo,
      session,
      loaded,
      chain,
      branch,
      images,
      skippedImages,
      references
    );
  } finally {
    await ctx.runRef.update({ activity: null }).catch(() => {});
  }
}

async function assessOutcome(
  ctx: RunContext,
  repo: RepoSession,
  session: AgentSession,
  loaded: { ticket: Ticket; project: Project },
  chain: Awaited<ReturnType<typeof loadSplitChainContext>>,
  branch: string,
  images: string[],
  skippedImages: number,
  references: ReferenceCheckout[]
): Promise<string | null> {
  const { ticket, project } = loaded;
  const { parent, parts } = chain;
  const riskScope =
    parent && ticket.splitFromTicketId
      ? splitChainRiskScope(parent, parts)
      : { title: ticket.title, description: ticket.description };
  const riskHolderId = parent?.id ?? ticket.id;
  const allowSplit = !parent && mayProposeAutoSplit(ticket);
  const outcome = await session.prompt(
    riskPrompt({
      ticket: { ...riskScope, branch },
      project,
      context: ctx.run.context,
      images,
      skippedImages,
      references,
      allowSplit,
    }),
    { assess: true }
  );
  // The assessment may not change the tree; drop anything it left behind.
  await repo.discardChanges();
  if (outcome.question) {
    await askUser(ctx, repo, ticket, project, outcome.question);
    return null;
  }
  if (!outcome.risk) {
    if (outcome.isError && outcome.summary) {
      throw new Error(outcome.summary.slice(0, 1500));
    }
    throw new Error('Agentti ei tehnyt riskiarviota.');
  }
  const risk: TicketRisk = {
    ...outcome.risk,
    assessedAt: Date.now(),
    runId: ctx.run.id,
    decision: null,
    decidedAt: null,
  };
  const split = allowSplit ? normalizeSplitParts(outcome.splitParts ?? []) : [];
  const splitting = shouldAutoSplitParts(split);
  const splitList = split.map(part => `- ${part.title}`).join('\n');
  if (splitting && !needsApproval(risk.level, project.riskThreshold)) {
    await transitionOwnTicket(ctx, { risk });
    ctx.log.add(
      'status',
      `Riskiarvio: ${RISK_LABEL[risk.level]} – pilkotaan ${split.length} osaan`
    );
    await createSplitChain(db, ticket.id, split);
    await finishRun(ctx, {
      status: 'succeeded',
      phase: 'done',
      summary: `Pilkottu ${split.length} osaan:\n\n${splitList}`,
    });
    return null;
  }
  if (!needsApproval(risk.level, project.riskThreshold)) {
    await transitionTicket(db, riskHolderId, { risk });
    ctx.log.add(
      'status',
      riskHolderId !== ticket.id
        ? `Riskiarvio tallennettu päätikettiin (${RISK_LABEL[risk.level]}) – jatketaan osan toteutukseen`
        : `Riskiarvio: ${RISK_LABEL[risk.level]} – jatketaan toteutukseen`
    );
    return risk.plan;
  }
  await transitionTicket(
    db,
    riskHolderId,
    {
      status: 'needs_approval',
      risk,
      ...(splitting ? { splitProposal: split } : {}),
    },
    `Riskiarvio: ${RISK_LABEL[risk.level]}. Agentti odottaa lupaasi ennen kuin muuttaa koodia.\n\n${risk.summary}${
      splitting
        ? `\n\nAgentti ehdottaa pilkkomista ${split.length} osaan; hyväksyntä luo osat ja ajaa ne järjestyksessä:\n\n${splitList}`
        : ''
    }`
  );
  if (riskHolderId !== ticket.id) {
    await transitionOwnTicket(
      ctx,
      { status: 'todo', currentRunId: null },
      'Odottaa päätiketin riskilupaa.'
    );
  }
  await finishRun(ctx, {
    status: 'needs_approval',
    phase: 'done',
    summary: risk.summary,
  });
  return null;
}
