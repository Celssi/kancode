import { setTimeout as sleep } from 'node:timers/promises';
import { errorMessage } from '../../shared/errors.ts';
import { docOf } from '../../shared/firestore.ts';
import { addComment, loadTicket } from '../../shared/flow.ts';
import {
  chainRisk,
  resolveSplitBranch,
  splitChainWorkNote,
} from '../../shared/splitChain.ts';
import { loadSplitChainContext } from '../../shared/splitChainContext.ts';
import { applyLlmEnv, resolveLlmConfig, type Env } from '../../shared/llm.ts';
import { separateAssessSession } from '../../shared/ollamaTuning.ts';
import { tryRequeueAfterOllamaFlake } from './ollamaRecovery.ts';
import {
  APP_SETTINGS_PATH,
  branchName,
  isPullFollowUp,
  type AppSettings,
  type Run,
} from '../../shared/types.ts';
import { runSetup, verify } from './checks.ts';
import { CI_GRACE_MS, RUN_ID, WORKDIR, db } from './config.ts';
import { checkoutDir, reusesCheckouts } from './localCache.ts';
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
import { commitMessage, ticketPrompt } from './prompt.ts';
import {
  noteTestGateOnPull,
  postPullComment,
  postReview,
  publishPullRequest,
} from './pullRequest.ts';
import { mergeBaseBranch, RepoSession } from './repo.ts';
import { repoToken, requestCiEvaluation } from './githubAccess.ts';
import { reviewLoop } from './reviewLoop.ts';
import { agentLimits } from './limits.ts';
import { shouldAssess } from './risk.ts';
import { AgentSession } from './session.ts';
import { assess, askUser, fixCiGate } from './assess.ts';
import {
  loadImages,
  loadMcpServers,
  loadPriorWork,
  loadReferences,
} from './prepare.ts';

function noop() {}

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
