import { setTimeout as sleep } from 'node:timers/promises';
import { errorMessage } from '../../shared/errors.ts';
import { docOf } from '../../shared/firestore.ts';
import {
  addComment,
  evaluateTicketCi,
  loadTicket,
  transitionTicket,
} from '../../shared/flow.ts';
import { installationToken } from '../../shared/github.ts';
import { continuationNote } from '../../shared/resume.ts';
import {
  branchName,
  isPullFollowUp,
  type Project,
  type Run,
  type Ticket,
} from '../../shared/types.ts';
import { downloadAttachments } from './attachments.ts';
import { runSetup, verify } from './checks.ts';
import { CI_GRACE_MS, RUN_ID, WORKDIR, db } from './config.ts';
import type { EventLog } from './events.ts';
import {
  createContext,
  failOnTerminate,
  failRun,
  finishRun,
  releaseTicket,
  type RunContext,
} from './lifecycle.ts';
import { commitMessage, conflictContext, ticketPrompt } from './prompt.ts';
import {
  postPullComment,
  postReview,
  publishPullRequest,
} from './pullRequest.ts';
import { RepoSession } from './repo.ts';
import { reviewLoop } from './reviewLoop.ts';
import { agentLimits } from './limits.ts';
import { AgentSession } from './session.ts';

/** Images for the agent; a failed download is logged and skipped. */
async function loadImages(ticket: Ticket, log: EventLog): Promise<string[]> {
  const images = await downloadAttachments(
    ticket,
    `${WORKDIR}/../attachments`
  ).catch(error => {
    log.add('error', `Kuvien lataus epäonnistui: ${errorMessage(error)}`);
    return [] as string[];
  });
  if (images.length)
    log.add('status', `${images.length} kuvaa liitetty agentille`);
  return images;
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

/** The agent asked a question: save the work and wait for the answer. */
async function askUser(
  ctx: RunContext,
  repo: RepoSession,
  ticket: Ticket,
  question: string
) {
  if (
    await repo.commitAll(`WIP: ${ticket.title}\n\nKancode ticket ${ticket.id}`)
  ) {
    await repo.push();
  }
  await addComment(db, ticket.id, 'agent', question);
  await transitionTicket(db, ticket.id, { status: 'needs_input' });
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

/** Clone → setup → agent → checks → review → PR. */
async function execute(ctx: RunContext) {
  const { run, log, ticketRef } = ctx;
  await ctx.runRef.update({ status: 'running', heartbeatAt: Date.now() });
  const loaded = await loadTicket(db, run.ticketId);
  if (!loaded) throw new Error('Tikettiä tai projektia ei löydy.');
  const { ticket, project } = loaded;
  const branch = ticket.branch ?? branchName(ticket);
  ticket.branch = branch;
  await ticketRef.update({ branch, updatedAt: Date.now() });

  await log.phase('cloning', `Kloonataan ${project.repoFullName}`);
  const repo = await RepoSession.clone({
    dir: WORKDIR,
    branch,
    token: await installationToken(project.installationId),
    repoFullName: project.repoFullName,
    log,
  });
  ctx.wip = { repo, ticket };
  const baseSha = await repo.headSha();
  // A conflict fix merges the base branch first, so setup sees the result.
  const work =
    run.kind === 'resolve_conflicts'
      ? { ...run, context: await mergeBaseBranch(repo, project, log) }
      : run;
  // Independent preparation: setup works in the tree, images go next to it,
  // and the prior-work check only reads git history.
  const [setupLog, images, priorWork] = await Promise.all([
    runSetup(project.setupCommands, WORKDIR, log),
    loadImages(ticket, log),
    isPullFollowUp(run.kind) ? null : loadPriorWork(ctx, repo, project),
  ]);

  await log.phase('planning', 'Agentti aloittaa');
  const session = new AgentSession({
    cwd: WORKDIR,
    agentNotes: project.agentNotes,
    log,
    totals: ctx.totals,
    limits: agentLimits(project, process.env),
  });
  const first = await session.prompt(
    ticketPrompt({ ticket, project, run: work, setupLog, images, priorWork })
  );
  if (first.question) {
    await askUser(ctx, repo, ticket, first.question);
    return;
  }
  if (first.isError && !first.summary) {
    throw new Error(
      'Agentti pysähtyi ennen kuin työ valmistui (kierros- tai budjettiraja).'
    );
  }

  await verify({ project, ticket, repo, session, log });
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
  const pull = await publishPullRequest({
    project,
    ticket,
    branch,
    kind: run.kind,
    summary,
    persist: pr =>
      ticketRef.update({
        prNumber: pr.number,
        prUrl: pr.html_url,
        updatedAt: Date.now(),
      }),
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
  await transitionTicket(db, ticket.id, {
    status: 'review',
    ciState: 'pending',
    review,
    prNumber: pull.number,
    prUrl: pull.html_url,
  });
  log.add('status', `PR #${pull.number}: ${pull.html_url}`);
  await finishRun(ctx, { status: 'succeeded', phase: 'done', summary });

  // Repos without CI merge now; with CI, the webhook takes it from here.
  await sleep(CI_GRACE_MS);
  await evaluateTicketCi(db, ticket.id).catch(error =>
    console.error('CI evaluation failed', error)
  );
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
    await failRun(ctx, {
      error: message,
      why: 'ajo epäonnistui',
      comment: `Agenttiajo epäonnistui:\n\n\`\`\`\n${message.slice(0, 1500)}\n\`\`\``,
    });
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
