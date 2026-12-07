import { setTimeout as sleep } from 'node:timers/promises';
import type { McpServerConfig } from '@anthropic-ai/claude-agent-sdk';
import { errorMessage } from '../../shared/errors.ts';
import { docOf } from '../../shared/firestore.ts';
import {
  addComment,
  evaluateTicketCi,
  loadTicket,
  transitionTicket,
} from '../../shared/flow.ts';
import { installationToken, readOnlyRepoToken } from '../../shared/github.ts';
import {
  agentServerConfig,
  MCP_PRIVATE_DOC,
  McpServerList,
} from '../../shared/mcp.ts';
import { resolveReferenceRepos } from '../../shared/referenceRepos.ts';
import { continuationNote } from '../../shared/resume.ts';
import {
  branchName,
  needsApproval,
  RISK_LABEL,
  type TicketRisk,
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
import {
  commitMessage,
  conflictContext,
  ticketPrompt,
  type ReferenceClone,
} from './prompt.ts';
import {
  postPullComment,
  postReview,
  publishPullRequest,
} from './pullRequest.ts';
import { cloneReference, RepoSession } from './repo.ts';
import { reviewLoop } from './reviewLoop.ts';
import { agentLimits } from './limits.ts';
import { riskPrompt, shouldAssess } from './risk.ts';
import { AgentSession } from './session.ts';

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
async function loadImages(ticket: Ticket, log: EventLog): Promise<string[]> {
  const images = await downloadAttachments(
    ticket,
    `${WORKDIR}/../attachments`
  ).catch(error => {
    log.add('error', `Liitteiden lataus epäonnistui: ${errorMessage(error)}`);
    return [] as string[];
  });
  if (images.length) {
    log.add('status', `${images.length} liitettä annettu agentille`);
  }
  return images;
}

/**
 * Clones the ticket's reference repos next to the working tree, each with a
 * read-only token of its own project. Only connected projects are used; a
 * failed clone is logged and skipped.
 */
async function loadReferences(
  ticket: Ticket,
  project: Project,
  log: EventLog
): Promise<ReferenceClone[]> {
  try {
    const snap = await db.collection('projects').get();
    const wanted = resolveReferenceRepos(
      ticket,
      project.repoFullName,
      snap.docs.map(doc => docOf<Project>(doc))
    );
    const clones = await Promise.all(
      wanted.map(async ref => {
        try {
          const path = await cloneReference({
            parentDir: `${WORKDIR}/../references`,
            repoFullName: ref.repoFullName,
            token: await readOnlyRepoToken(
              ref.installationId,
              ref.repoFullName
            ),
          });
          return [{ repoFullName: ref.repoFullName, path }];
        } catch (error) {
          log.add(
            'error',
            `Viiterepon ${ref.repoFullName} kloonaus epäonnistui: ${errorMessage(error).slice(0, 500)}`
          );
          return [];
        }
      })
    );
    const references = clones.flat();
    if (references.length) {
      log.add(
        'status',
        `Viiterepot: ${references.map(r => r.repoFullName).join(', ')}`
      );
    }
    return references;
  } catch (error) {
    log.add(
      'error',
      `Viiterepojen haku epäonnistui: ${errorMessage(error).slice(0, 500)}`
    );
    return [];
  }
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
  images: string[],
  references: ReferenceClone[]
): Promise<string | null> {
  const { ticket, project } = loaded;
  await ctx.log.phase('planning', 'Arvioidaan riskit');
  const outcome = await session.prompt(
    riskPrompt({
      ticket,
      project,
      context: ctx.run.context,
      images,
      references,
    }),
    { assess: true }
  );
  // The assessment may not change the tree; drop anything it left behind.
  await repo.discardChanges();
  if (outcome.question) {
    await askUser(ctx, repo, ticket, outcome.question);
    return null;
  }
  if (!outcome.risk) {
    throw new Error('Agentti ei tehnyt riskiarviota.');
  }
  const risk: TicketRisk = {
    ...outcome.risk,
    assessedAt: Date.now(),
    runId: ctx.run.id,
    decision: null,
    decidedAt: null,
  };
  if (!needsApproval(risk.level, project.riskThreshold)) {
    await transitionTicket(db, ticket.id, { risk });
    ctx.log.add(
      'status',
      `Riskiarvio: ${RISK_LABEL[risk.level]} – jatketaan toteutukseen`
    );
    return risk.plan;
  }
  await transitionTicket(
    db,
    ticket.id,
    { status: 'needs_approval', risk },
    `Riskiarvio: ${RISK_LABEL[risk.level]}. Agentti odottaa lupaasi ennen kuin muuttaa koodia.\n\n${risk.summary}`
  );
  await finishRun(ctx, {
    status: 'needs_approval',
    phase: 'done',
    summary: risk.summary,
  });
  return null;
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
  // the prior-work check only reads git history, and reference repos are
  // cloned outside the working tree.
  const [setupLog, images, priorWork, mcpServers, references] =
    await Promise.all([
      runSetup(project.setupCommands, WORKDIR, log),
      loadImages(ticket, log),
      isPullFollowUp(run.kind) ? null : loadPriorWork(ctx, repo, project),
      loadMcpServers(project.id, log),
      loadReferences(ticket, project, log),
    ]);

  await log.phase('planning', 'Agentti aloittaa');
  const session = new AgentSession({
    cwd: WORKDIR,
    agentNotes: project.agentNotes,
    log,
    totals: ctx.totals,
    limits: agentLimits(project, process.env),
    mcpServers,
  });
  let plan: string | null = null;
  if (shouldAssess(run, project, ticket)) {
    plan = await assess(ctx, repo, session, loaded, images, references);
    if (plan === null) return;
  }
  const first = await session.prompt(
    ticketPrompt({
      ticket,
      project,
      run: work,
      setupLog,
      images,
      priorWork,
      plan,
      references,
    })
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
