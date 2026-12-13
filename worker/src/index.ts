import { setTimeout as sleep } from 'node:timers/promises';
import type { McpServerConfig } from '@anthropic-ai/claude-agent-sdk';
import { errorMessage } from '../../shared/errors.ts';
import { docOf } from '../../shared/firestore.ts';
import { addComment, loadTicket, transitionTicket } from '../../shared/flow.ts';
import {
  agentServerConfig,
  MCP_PRIVATE_DOC,
  McpServerList,
} from '../../shared/mcp.ts';
import { continuationNote } from '../../shared/resume.ts';
import {
  chainRisk,
  resolveSplitBranch,
  splitChainRiskScope,
  splitChainWorkNote,
} from '../../shared/splitChain.ts';
import { loadSplitChainContext } from '../../shared/splitChainContext.ts';
import {
  createSplitChain,
  mayProposeAutoSplit,
  normalizeSplitParts,
  shouldAutoSplitParts,
} from '../../shared/splitApply.ts';
import {
  isValidRepoName,
  resolveReferenceRepos,
  type ReferenceCheckout,
} from '../../shared/referenceRepos.ts';
import { applyLlmEnv, resolveLlmConfig, type Env } from '../../shared/llm.ts';
import { separateAssessSession } from '../../shared/ollamaTuning.ts';
import { tryRequeueAfterOllamaFlake } from './ollamaRecovery.ts';
import {
  APP_SETTINGS_PATH,
  branchName,
  needsApproval,
  RISK_LABEL,
  type TicketRisk,
  isPullFollowUp,
  type AppSettings,
  type Project,
  type Run,
  type TestGateHold,
  type Ticket,
} from '../../shared/types.ts';
import { attachmentsForAgent } from '../../shared/attachments.ts';
import type { LlmProvider } from '../../shared/types.ts';
import { downloadAttachments } from './attachments.ts';
import { runSetup, verify } from './checks.ts';
import { CI_GRACE_MS, RUN_ID, WORKDIR, db } from './config.ts';
import { checkoutDir, reusesCheckouts } from './localCache.ts';
import type { EventLog } from './events.ts';
import {
  confirmRunning,
  createContext,
  syncRunProgress,
  startLiveProgressSync,
  startWipCheckpoint,
  failOnTerminate,
  failRun,
  finishRun,
  releaseTicket,
  transitionOwnTicket,
  type RunContext,
} from './lifecycle.ts';
import { commitMessage, conflictContext, ticketPrompt } from './prompt.ts';
import {
  noteTestGateOnPull,
  postPullComment,
  postReview,
  publishPullRequest,
} from './pullRequest.ts';
import {
  assessRunDiff,
  settleTestGateHold,
  testGateLogLine,
} from '../../shared/testGate.ts';
import { cloneReference, RepoSession } from './repo.ts';
import {
  referenceToken,
  repoToken,
  requestCiEvaluation,
} from './githubAccess.ts';
import { reviewLoop } from './reviewLoop.ts';
import { agentLimits } from './limits.ts';
import { riskPrompt, shouldAssess } from './risk.ts';
import { AgentSession } from './session.ts';

function noop() {}

/**
 * The project's MCP servers for the agent. A broken config is logged and
 * skipped: the agent can work without them.
 */
async function loadMcpServers(
  projectId: string,
  log: EventLog
): Promise<Record<string, McpServerConfig>> {
  const snap = await db.doc(`projects/${projectId}/${MCP_PRIVATE_DOC}`).get();
  if (!snap.exists) return {};
  const parsed = McpServerList.safeParse(snap.get('servers') ?? []);
  if (!parsed.success) {
    log.add('error', 'Projektin MCP-asetukset ovat virheelliset; ohitetaan.');
    return {};
  }
  if (parsed.data.length > 0) {
    log.add(
      'status',
      `MCP-palvelimet: ${parsed.data.map(s => s.name).join(', ')}`
    );
  }
  return Object.fromEntries(
    parsed.data.map(server => [server.name, agentServerConfig(server)])
  );
}

/** Attachments for the agent; a failed download is logged and skipped. */
async function loadImages(
  ticket: Ticket,
  log: EventLog,
  provider: LlmProvider
): Promise<{ paths: string[]; skippedImages: number }> {
  const { attachments, skippedImages } = attachmentsForAgent(
    ticket.attachments,
    provider
  );
  if (skippedImages > 0) {
    log.add(
      'status',
      `${skippedImages} kuvaa ohitettiin (paikallinen malli ei tue vision-kuvia)`
    );
  }
  const paths = await downloadAttachments(
    { ...ticket, attachments },
    `${WORKDIR}/../attachments`
  ).catch(error => {
    log.add('error', `Liitteiden lataus epäonnistui: ${errorMessage(error)}`);
    return [] as string[];
  });
  if (paths.length) {
    log.add('status', `${paths.length} liitettä annettu agentille`);
  }
  return { paths, skippedImages };
}

/**
 * Clones the ticket's reference repos next to the working tree. A repo that
 * fails to clone is logged and left out; the run continues with the rest.
 */
async function loadReferences(
  ticket: Ticket,
  log: EventLog,
  reuse: boolean
): Promise<ReferenceCheckout[]> {
  const snap = await db.collection('projects').get();
  const projects = snap.docs.map(doc => docOf<Project>(doc));
  const names = resolveReferenceRepos(ticket, projects).filter(isValidRepoName);
  const byRepo = new Map(
    projects.map(project => [project.repoFullName.toLowerCase(), project])
  );
  const loaded = await Promise.all(
    names.map(async repoFullName => {
      const refProject = byRepo.get(repoFullName.toLowerCase());
      if (!refProject) return null;
      try {
        const token = await referenceToken(repoFullName);
        if (!token) throw new Error('Kancode ei antanut lukuoikeutta.');
        const dir = await cloneReference({
          root: `${WORKDIR}/../references`,
          repoFullName,
          reuse,
          token,
        });
        log.add('status', `Viiterepo ${repoFullName}`);
        return { repoFullName, dir };
      } catch (error) {
        log.add(
          'error',
          `Viiterepon ${repoFullName} lataus epäonnistui: ${errorMessage(error).slice(0, 300)}`
        );
        return null;
      }
    })
  );
  return loaded.filter(item => item !== null);
}

/** Commits already on the branch, plus the previous run's note, for the next attempt. */
async function loadPriorWork(
  ctx: RunContext,
  repo: RepoSession,
  project: Project
): Promise<string | null> {
  try {
    const count = await repo.commitsAhead(project.defaultBranch);
    if (count <= 0) return null;
    const snap = await db
      .collection('runs')
      .where('ticketId', '==', ctx.run.ticketId)
      .orderBy('startedAt', 'desc')
      .limit(5)
      .get();
    const previous = snap.docs
      .map(doc => docOf<Run>(doc))
      .find(item => item.id !== RUN_ID);
    return continuationNote({
      commitsAhead: count,
      previous: previous
        ? {
            status: previous.status,
            error: previous.error,
            summary: previous.summary,
          }
        : null,
    });
  } catch (error) {
    // Without the note the agent still sees the commits; carry on.
    ctx.log.add(
      'error',
      `Aiemman työn tarkistus epäonnistui: ${errorMessage(error).slice(0, 500)}`
    );
    return null;
  }
}

/**
 * The fix_ci diff against the run's starting commit. A clean run keeps an
 * earlier hold; a run that touched tests records a new one. The ticket is
 * still in progress here, so CI cannot merge before the hold is saved.
 */
async function fixCiGate(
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
async function askUser(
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

/** Merges the base branch for a conflict fix; returns the agent's context. */
async function mergeBaseBranch(
  repo: RepoSession,
  project: Project,
  log: EventLog
): Promise<string> {
  await log.phase('setup', `Yhdistetään ${project.defaultBranch}`);
  const conflicts = await repo.mergeBase(project.defaultBranch);
  log.add(
    'status',
    conflicts.length
      ? `Konflikteja ${conflicts.length} tiedostossa`
      : 'Yhdistäminen onnistui ilman konflikteja'
  );
  return conflictContext(conflicts);
}

/**
 * Assesses the ticket's risk before any code is written. Returns the plan
 * to implement, or null when the run stopped (a question, or the owner's
 * approval is needed).
 */
async function assess(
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

/** Clone → setup → agent → checks → review → PR. */
async function execute(ctx: RunContext) {
  const stopLiveProgress = startLiveProgressSync(ctx);
  let stopWip: () => void = noop;
  try {
    stopWip = await executeRun(ctx);
  } finally {
    stopWip();
    stopLiveProgress();
    ctx.inFlight = null;
  }
}

async function executeRun(ctx: RunContext): Promise<() => void> {
  const { run, log, ticketRef } = ctx;
  let stopWip: () => void = noop;
  await confirmRunning(ctx);
  const loaded = await loadTicket(db, run.ticketId);
  if (!loaded) throw new Error('Tikettiä tai projektia ei löydy.');
  const { ticket, project } = loaded;
  const chain = await loadSplitChainContext(db, ticket);
  const parent = chain.parent;
  const branch =
    resolveSplitBranch(ticket, parent) ?? ticket.branch ?? branchName(ticket);
  ticket.branch = branch;
  await ticketRef.update({ branch, updatedAt: Date.now() });

  await log.phase('cloning', `Kloonataan ${project.repoFullName}`);
  const reuse = reusesCheckouts(process.env);
  const repo = await RepoSession.clone({
    dir: checkoutDir(WORKDIR, project.repoFullName, reuse),
    branch,
    token: repoToken,
    repoFullName: project.repoFullName,
    log,
    ...(reuse ? { reuse: { baseBranch: project.defaultBranch } } : {}),
  });
  ctx.wip = { repo, ticket };
  const baseSha = await repo.headSha();
  // A conflict fix merges the base branch first, so setup sees the result.
  const work =
    run.kind === 'resolve_conflicts'
      ? { ...run, context: await mergeBaseBranch(repo, project, log) }
      : run;
  const appSettings = (await db.doc(APP_SETTINGS_PATH).get()).data() as
    AppSettings | undefined;
  const llm = resolveLlmConfig(process.env, appSettings);
  applyLlmEnv(llm, process.env);
  log.add('status', `LLM: ${llm.provider} (${llm.model})`);

  // Independent preparation: setup works in the tree, images go next to it,
  // and the prior-work check only reads git history.
  const [setupLog, attachmentLoad, priorWork, mcpServers, references] =
    await Promise.all([
      runSetup(project.setupCommands, repo.dir, log, { cache: reuse }),
      loadImages(ticket, log, llm.provider),
      isPullFollowUp(run.kind) ? null : loadPriorWork(ctx, repo, project),
      loadMcpServers(project.id, log),
      loadReferences(ticket, log, reuse),
    ]);
  const images = attachmentLoad.paths;
  const skippedImages = attachmentLoad.skippedImages;

  await log.phase('planning', 'Agentti aloittaa');
  const limits = agentLimits(project, process.env, appSettings);
  ctx.limits = limits;
  const newSession = () =>
    new AgentSession({
      cwd: repo.dir,
      agentNotes: project.agentNotes,
      log,
      totals: ctx.totals,
      limits,
      mcpServers,
      onTotals: () => syncRunProgress(ctx),
      onLiveMetrics: metrics => {
        ctx.inFlight = metrics;
        syncRunProgress(ctx);
      },
    });
  const session = newSession();
  const chainRiskState = chainRisk(ticket, parent);
  let plan: string | null = null;
  if (shouldAssess(run, project, ticket, parent)) {
    // On Ollama the implementer starts from the plan alone, so the assessment
    // transcript does not fill the small context window.
    const assessSession = separateAssessSession(
      limits.llm.provider,
      process.env as Env
    )
      ? newSession()
      : session;
    plan = await assess(
      ctx,
      repo,
      assessSession,
      loaded,
      chain,
      branch,
      images,
      skippedImages,
      references
    );
    if (plan === null) return stopWip;
  } else if (chainRiskState?.plan) {
    plan = chainRiskState.plan;
  }
  stopWip = startWipCheckpoint(ctx, process.env);
  const splitNote = parent
    ? splitChainWorkNote(
        ticket,
        chain.partIndex,
        chain.parts.length || 1,
        parent
      )
    : null;
  const first = await session.prompt(
    ticketPrompt({
      ticket,
      project,
      run: work,
      setupLog,
      images,
      skippedImages,
      priorWork,
      plan,
      references,
      splitNote,
    })
  );
  if (first.question) {
    await askUser(
      ctx,
      repo,
      ticket,
      project,
      first.question,
      run.kind === 'fix_ci' ? baseSha : null
    );
    return stopWip;
  }
  if (first.isError) {
    throw new Error(
      first.summary?.slice(0, 1500) ||
        'Agentti pysähtyi ennen kuin työ valmistui (kierros- tai budjettiraja).'
    );
  }

  await repo.saveWip(
    ticket,
    'Toteutusvaihe valmis tässä ajossa, tarkistukset seuraavaksi'
  );

  await verify({
    project,
    ticket,
    repo,
    session,
    log,
    failedFirst: limits.llm.provider === 'ollama',
  });
  await repo.commitAll(commitMessage(ticket, run.kind));
  if ((await repo.headSha()) === baseSha) {
    throw new Error('Agentti ei tehnyt muutoksia.');
  }
  const { review, reviewText } = await reviewLoop({
    project,
    ticket,
    repo,
    session,
    log,
  });

  await log.phase('pushing', 'Avataan pull request');
  await repo.push();
  const summary = session.outcome.summary;
  const prTitle = parent?.title ?? ticket.title;
  const pull = await publishPullRequest({
    project,
    ticket,
    branch,
    kind: run.kind,
    summary,
    prTitle,
    persist: async pullRef => {
      const patch = {
        prNumber: pullRef.number,
        prUrl: pullRef.html_url,
        updatedAt: Date.now(),
      };
      await ticketRef.update(patch);
      if (parent) {
        await db.collection('tickets').doc(parent.id).update(patch);
      }
    },
  });
  if (isPullFollowUp(run.kind) && summary) {
    await addComment(db, ticket.id, 'agent', summary);
  }
  // The reviewer asked on GitHub, so the answer goes there too.
  if (run.kind === 'address_review' && summary) {
    await postPullComment(project, pull.number, summary, log);
  }
  if (review) {
    await postReview(project, pull.number, reviewText, log);
    await addComment(db, ticket.id, 'agent', reviewText);
  }
  // Still in progress until the transition below, so a green check on this
  // push cannot merge before a test-gate hold is stored with it.
  const gate =
    run.kind === 'fix_ci' ? await fixCiGate(repo, baseSha, ticket, log) : null;
  if (gate?.tripped && gate.stored) {
    await noteTestGateOnPull(project, pull.number, gate.stored.reason, log);
  }
  await transitionOwnTicket(
    ctx,
    {
      status: 'review',
      ciState: 'pending',
      review,
      prNumber: pull.number,
      prUrl: pull.html_url,
      ...(gate ? { testGateHold: gate.stored } : {}),
    },
    gate?.tripped && gate.stored ? gate.stored.reason : undefined
  );
  log.add('status', `PR #${pull.number}: ${pull.html_url}`);
  await finishRun(ctx, { status: 'succeeded', phase: 'done', summary });

  // The run is done: stop touching the checkout and let the next queued run
  // start now instead of after the CI grace period.
  stopWip();
  await releaseTicket(ctx);
  // Repos without CI merge now; with CI, the webhook takes it from here.
  await sleep(CI_GRACE_MS);
  await requestCiEvaluation().catch(error =>
    console.error('CI evaluation failed', error)
  );
  return noop;
}

async function main() {
  if (!RUN_ID) throw new Error('RUN_ID is not set.');
  const runSnap = await db.collection('runs').doc(RUN_ID).get();
  if (!runSnap.exists) throw new Error(`Run ${RUN_ID} not found.`);
  const ctx = createContext(docOf<Run>(runSnap));
  failOnTerminate(ctx);
  try {
    await execute(ctx);
  } catch (error) {
    const message = errorMessage(error);
    // A lost run was moved on by whoever ended it: write nothing.
    if (ctx.lost) return;
    const requeued =
      ctx.limits &&
      (await tryRequeueAfterOllamaFlake(ctx, message, ctx.limits));
    if (!requeued) {
      await failRun(ctx, {
        error: message,
        why: 'ajo epäonnistui',
        comment: `Agenttiajo epäonnistui:\n\n\`\`\`\n${message.slice(0, 1500)}\n\`\`\``,
      });
    }
  } finally {
    await ctx.log.flush();
    await releaseTicket(ctx);
  }
}

main().then(
  () => process.exit(0),
  error => {
    console.error(error);
    process.exit(1);
  }
);
