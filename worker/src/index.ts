import { mkdir, rm, writeFile } from 'node:fs/promises';
import { JobsClient } from '@google-cloud/run';
import { Storage } from '@google-cloud/storage';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { dispatchQueuedRuns } from '../../shared/dispatch.ts';
import { addComment, evaluateTicketCi } from '../../shared/flow.ts';
import {
  installationOctokit,
  installationToken,
  splitRepo,
} from '../../shared/github.ts';
import { continuationNote } from '../../shared/resume.ts';
import {
  ATTACHMENT_BUCKET,
  MAX_REVIEW_FIX_ROUNDS,
  blockingFindings,
  branchName,
  type TicketReview,
  type Project,
  type Run,
  type Ticket,
} from '../../shared/types.ts';
import { runAgent, type AgentOutcome } from './agent.ts';
import { reviewChanges, reviewMarkdown } from './review.ts';
import { EventLog } from './events.ts';
import { must, sh } from './shell.ts';

const RUN_ID = process.env.RUN_ID ?? '';
const FIREBASE_PROJECT = process.env.FIREBASE_PROJECT_ID || 'kancode-celssi';
const WORKDIR = process.env.WORKDIR || '/workspace/repo';
const APP_URL = process.env.APP_URL || 'https://kancode.celssi.fi';
/** Agent retries after the project's test commands fail. */
const VERIFY_RETRIES = 2;

const db: Firestore = getFirestore(
  getApps()[0] ?? initializeApp({ projectId: FIREBASE_PROJECT })
);

/** Returns false when the run already finished and the process should keep going. */
let onTerminate: (() => Promise<boolean>) | null = null;
process.once('SIGTERM', () => {
  void (async () => {
    let stop = true;
    try {
      stop = (await onTerminate?.()) !== false;
    } catch (error) {
      console.error('SIGTERM handler failed', error);
    }
    if (stop) process.exit(1);
  })();
});

type PullRef = { number: number; html_url: string };

/** The open PR for this branch: the number stored on the ticket, or a search by head. */
async function openPull(
  octokit: ReturnType<typeof installationOctokit>,
  owner: string,
  repo: string,
  branch: string,
  known: number | null
): Promise<PullRef | null> {
  if (known) {
    const got = await octokit.pulls
      .get({ owner, repo, pull_number: known })
      .then(response => response.data)
      .catch(() => null);
    if (got?.state === 'open')
      return { number: got.number, html_url: got.html_url };
  }
  const { data } = await octokit.pulls.list({
    owner,
    repo,
    head: `${owner}:${branch}`,
    state: 'open',
    per_page: 20,
  });
  const found = data.find(pr => pr.head.ref === branch);
  if (found) return { number: found.number, html_url: found.html_url };
  // Branch names contain a slash, which the head filter sometimes drops.
  const searched = await octokit.search
    .issuesAndPullRequests({
      q: `repo:${owner}/${repo} is:pr is:open head:"${branch}"`,
    })
    .then(response => response.data.items)
    .catch(() => []);
  const hit = searched.find(item => item.pull_request);
  if (!hit) return null;
  return { number: hit.number, html_url: hit.html_url };
}

/** Commits already on the branch, plus the previous run's note, for the next attempt. */
async function loadPriorWork(
  ticketId: string,
  defaultBranch: string,
  git: (args: string) => Promise<string>
): Promise<string | null> {
  const count = Number(
    (await git(`rev-list --count "origin/${defaultBranch}"..HEAD`)).trim()
  );
  if (!Number.isFinite(count) || count <= 0) return null;
  const snap = await db
    .collection('runs')
    .where('ticketId', '==', ticketId)
    .orderBy('startedAt', 'desc')
    .limit(5)
    .get();
  const previous = snap.docs
    .map(doc => ({ id: doc.id, ...doc.data() }) as Run)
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
}

async function startJob(runId: string): Promise<string | null> {
  const project = process.env.RUNNER_PROJECT_ID || 'celssi';
  const region = process.env.RUNNER_REGION || 'europe-north1';
  const job = process.env.RUNNER_JOB || 'kancode-runner';
  const [operation] = await new JobsClient().runJob({
    name: `projects/${project}/locations/${region}/jobs/${job}`,
    overrides: {
      containerOverrides: [{ env: [{ name: 'RUN_ID', value: runId }] }],
    },
  });
  return (operation.metadata as { name?: string } | undefined)?.name ?? null;
}

/** Downloads the ticket's images next to (not inside) the repository. */
async function downloadAttachments(ticket: Ticket): Promise<string[]> {
  const attachments = ticket.attachments ?? [];
  if (attachments.length === 0) return [];
  const dir = `${WORKDIR}/../attachments`;
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const bucket = new Storage().bucket(ATTACHMENT_BUCKET);
  const paths = attachments.map((attachment, index) => {
    const ext = attachment.path.split('.').pop() ?? 'png';
    return `${dir}/${index + 1}-${attachment.id.slice(0, 8)}.${ext}`;
  });
  await Promise.all(
    attachments.map((attachment, index) =>
      bucket.file(attachment.path).download({ destination: paths[index] })
    )
  );
  return paths;
}

function ticketPrompt(
  ticket: Ticket,
  project: Project,
  run: Run,
  setupLog: string,
  images: string[],
  priorWork: string | null
): string {
  const parts = [
    `# Ticket: ${ticket.title}`,
    ticket.description || '(no description)',
    `Repository: ${project.repoFullName} (base branch ${project.defaultBranch}). You are on branch ${ticket.branch}.`,
  ];
  if (images.length > 0) {
    parts.push(
      `The user attached ${images.length} image(s) to the ticket (screenshots or mockups). Look at each one with the Read tool before planning:\n${images.map(p => `- ${p}`).join('\n')}`
    );
  }
  if (project.testCommands.length > 0) {
    parts.push(
      `These commands must pass before the PR is opened (Kancode runs them after you finish):\n${project.testCommands.map(c => `- \`${c}\``).join('\n')}`
    );
  }
  if (setupLog) parts.push(`Setup output (tail):\n\`\`\`\n${setupLog}\n\`\`\``);
  if (run.kind !== 'fix_ci' && priorWork) parts.push(priorWork);
  if (run.kind === 'fix_ci') {
    parts.push(
      `The pull request for this ticket is open and CI FAILED. Your job now is to make CI pass. The branch already contains the earlier implementation. Failure report:\n\n${run.context}`
    );
  } else if (run.kind === 'resume') {
    parts.push(
      `You asked the user a question earlier and they answered. The branch contains your work so far. Conversation on the ticket:\n\n${run.context}\n\nContinue the implementation.`
    );
  }
  return parts.join('\n\n');
}

/** Before the repo is cloned there is nothing to save. */
async function noWipYet(_why: string): Promise<void> {}

async function main() {
  if (!RUN_ID) throw new Error('RUN_ID is not set.');
  const runRef = db.collection('runs').doc(RUN_ID);
  const runSnap = await runRef.get();
  if (!runSnap.exists) throw new Error(`Run ${RUN_ID} not found.`);
  const run = { id: runSnap.id, ...runSnap.data() } as Run;
  const ticketRef = db.collection('tickets').doc(run.ticketId);
  const log = new EventLog(db, RUN_ID);
  const totals = { cost: 0, turns: 0 };
  let saveWip: (why: string) => Promise<void> = noWipYet;

  const finishRun = async (patch: Partial<Run>) => {
    await log.flush();
    await runRef.update({
      ...patch,
      costUsd: totals.cost,
      turns: totals.turns,
      finishedAt: Date.now(),
    });
  };

  try {
    onTerminate = async () => {
      const status = (await runRef.get()).get('status');
      if (status === 'succeeded' || status === 'needs_input') return false;
      await saveWip('ajo keskeytyi');
      log.add('error', 'Ajo keskeytyi.');
      await finishRun({ status: 'failed', error: 'Ajo keskeytyi.' });
      await ticketRef.update({
        status: 'failed',
        currentRunId: null,
        updatedAt: Date.now(),
      });
      await addComment(
        db,
        run.ticketId,
        'system',
        'Ajo keskeytyi. Keskeneräinen työ on tallennettu haaraan, jos muutoksia ehti syntyä.'
      );
      await dispatchQueuedRuns(db, startJob).catch(error =>
        console.error('Dispatch failed', error)
      );
      return true;
    };

    await runRef.update({ status: 'running', heartbeatAt: Date.now() });
    const ticket = {
      id: run.ticketId,
      ...(await ticketRef.get()).data(),
    } as Ticket;
    const project = {
      id: run.projectId,
      ...(await db.collection('projects').doc(run.projectId).get()).data(),
    } as Project;
    const branch = ticket.branch ?? branchName(ticket);
    ticket.branch = branch;
    await ticketRef.update({ branch, updatedAt: Date.now() });

    // Clone
    await log.phase('cloning', `Kloonataan ${project.repoFullName}`);
    const token = await installationToken(project.installationId);
    const authed = `https://x-access-token:${token}@github.com/${project.repoFullName}.git`;
    await rm(WORKDIR, { recursive: true, force: true });
    await mkdir(WORKDIR, { recursive: true });
    await must(`git clone --filter=blob:none "${authed}" "${WORKDIR}"`, {
      secret: token,
    });
    const git = (args: string) =>
      must(`git ${args}`, { cwd: WORKDIR, secret: token });
    // The agent works without the token; Kancode pushes with it explicitly.
    await git(
      `remote set-url origin https://github.com/${project.repoFullName}.git`
    );
    await git(`config user.name "Kancode Agent"`);
    await git(`config user.email "kancode-agent@users.noreply.github.com"`);
    const remoteBranch = await sh(
      `git ls-remote --exit-code --heads "${authed}" "${branch}"`,
      {
        cwd: WORKDIR,
      }
    );
    if (remoteBranch.code === 0) {
      await git(`fetch "${authed}" "${branch}:${branch}"`);
      await git(`checkout "${branch}"`);
      log.add('status', `Jatketaan haaraa ${branch}`);
    } else {
      await git(`checkout -b "${branch}"`);
    }
    const baseSha = (await git(`rev-parse HEAD`)).trim();

    const commitAll = async (message: string): Promise<boolean> => {
      await git('add -A');
      const staged = await sh('git diff --cached --quiet', { cwd: WORKDIR });
      if (staged.code === 0) return false;
      const file = `${WORKDIR}/../.kancode-commit-msg`;
      await writeFile(file, message);
      await git(`commit -q -F "${file}"`);
      return true;
    };
    const push = () => git(`push "${authed}" "HEAD:refs/heads/${branch}"`);
    saveWip = async (why: string) => {
      try {
        const committed = await commitAll(
          `WIP: ${ticket.title}\n\nKancode ticket ${ticket.id}\n\n${why}`.slice(
            0,
            2000
          )
        );
        if (!committed) return;
        await push();
        log.add('status', 'Keskeneräinen työ tallennettu haaraan');
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        log.add(
          'error',
          `Keskeneräisen työn tallennus epäonnistui: ${message.slice(0, 500)}`
        );
      }
    };

    // Setup
    let setupLog = '';
    if (project.setupCommands.length > 0) {
      await log.phase('setup', 'Asennetaan riippuvuudet');
      for (const command of project.setupCommands) {
        log.add('tool', `$ ${command}`);
        const result = await sh(command, { cwd: WORKDIR });
        if (result.code !== 0) {
          setupLog += `$ ${command} (exit ${result.code})\n${result.output.slice(-2000)}\n`;
          log.add('error', `Asennus epäonnistui: ${command}`);
        }
      }
    }

    const images = await downloadAttachments(ticket).catch(error => {
      log.add(
        'error',
        `Kuvien lataus epäonnistui: ${error instanceof Error ? error.message : error}`
      );
      return [] as string[];
    });
    if (images.length)
      log.add('status', `${images.length} kuvaa liitetty agentille`);

    let priorWork: string | null = null;
    if (run.kind !== 'fix_ci') {
      priorWork = await loadPriorWork(
        ticket.id,
        project.defaultBranch,
        git
      ).catch(error => {
        const message = error instanceof Error ? error.message : String(error);
        log.add(
          'error',
          `Aiemman työn tarkistus epäonnistui: ${message.slice(0, 500)}`
        );
        return null;
      });
    }

    // Agent
    await log.phase('planning', 'Agentti aloittaa');
    const appendRules = project.agentNotes
      ? `Project-specific instructions from the owner:\n${project.agentNotes}`
      : '';
    const record = (outcome: AgentOutcome) => {
      totals.cost += outcome.costUsd;
      totals.turns += outcome.turns;
    };
    let outcome = await runAgent({
      cwd: WORKDIR,
      prompt: ticketPrompt(ticket, project, run, setupLog, images, priorWork),
      appendRules,
      log,
    });
    record(outcome);

    if (outcome.question) {
      if (
        await commitAll(`WIP: ${ticket.title}\n\nKancode ticket ${ticket.id}`)
      )
        await push();
      await addComment(db, ticket.id, 'agent', outcome.question);
      await ticketRef.update({ status: 'needs_input', updatedAt: Date.now() });
      await finishRun({
        status: 'needs_input',
        phase: 'done',
        summary: outcome.question,
      });
      return;
    }
    if (outcome.isError && !outcome.summary) {
      throw new Error(
        'Agentti pysähtyi ennen kuin työ valmistui (kierros- tai budjettiraja).'
      );
    }

    // Verify: the project's own checks must pass; the agent fixes failures.
    const verify = async () => {
      for (let attempt = 0; attempt <= VERIFY_RETRIES; attempt++) {
        if (project.testCommands.length === 0) return;
        await log.phase('verifying', 'Ajetaan testit');
        const failures: string[] = [];
        for (const command of project.testCommands) {
          log.add('tool', `$ ${command}`);
          const result = await sh(command, { cwd: WORKDIR });
          if (result.code !== 0)
            failures.push(
              `$ ${command} (exit ${result.code})\n${result.output.slice(-4000)}`
            );
        }
        if (failures.length === 0) {
          log.add('status', 'Testit menivät läpi');
          return;
        }
        await saveWip('testit epäonnistuivat');
        if (attempt === VERIFY_RETRIES) {
          throw new Error(
            `Testit epäonnistuvat edelleen:\n${failures.join('\n').slice(-3000)}`
          );
        }
        log.add('error', 'Testit epäonnistuivat – agentti korjaa');
        outcome = await runAgent({
          cwd: WORKDIR,
          prompt: `The required checks failed. Fix the code so they pass, then finish with the PR description again.\n\n${failures.join('\n\n')}`,
          appendRules,
          log,
          resume: outcome.sessionId,
        });
        record(outcome);
      }
    };
    await verify();

    const commitMessage =
      run.kind === 'fix_ci'
        ? `Fix CI: ${ticket.title}\n\nKancode ticket ${ticket.id}`
        : `${ticket.title}\n\nKancode ticket ${ticket.id}`;
    await commitAll(commitMessage);
    if ((await git('rev-parse HEAD')).trim() === baseSha) {
      throw new Error('Agentti ei tehnyt muutoksia.');
    }

    // Review: a fresh read-only agent reviews the diff; the implementer fixes
    // blocker/major findings, up to MAX_REVIEW_FIX_ROUNDS times.
    let review: TicketReview | null = null;
    let reviewText = '';
    for (let round = 1; round <= MAX_REVIEW_FIX_ROUNDS + 1; round++) {
      await log.phase(
        'reviewing',
        `Katselmoidaan muutokset (kierros ${round})`
      );
      const result = await reviewChanges({
        cwd: WORKDIR,
        ticket,
        baseBranch: project.defaultBranch,
        round,
        log,
      }).catch(error => {
        const message = error instanceof Error ? error.message : String(error);
        log.add('error', `Katselmointi epäonnistui: ${message.slice(0, 500)}`);
        return null;
      });
      // The reviewer may not change the tree; drop anything it left behind.
      await git('reset -q --hard HEAD');
      await git('clean -fdq');
      if (!result) break;
      totals.cost += result.costUsd;
      totals.turns += result.turns;
      const blocking = blockingFindings(result.findings);
      review = {
        verdict: result.verdict,
        summary: result.summary,
        findings: result.findings,
        rounds: round,
        blocking: blocking.length > 0,
        reviewedSha: (await git('rev-parse HEAD')).trim(),
        createdAt: Date.now(),
      };
      reviewText = reviewMarkdown(result, round, blocking.length > 0);
      log.add(
        blocking.length ? 'error' : 'status',
        blocking.length
          ? `Katselmointi: ${blocking.length} korjattavaa löydöstä`
          : `Katselmointi hyväksyi muutokset${result.findings.length ? ` (${result.findings.length} pientä huomiota)` : ''}`
      );
      if (blocking.length === 0 || round > MAX_REVIEW_FIX_ROUNDS) break;

      outcome = await runAgent({
        cwd: WORKDIR,
        prompt: `A code reviewer found problems that must be fixed before merge. Fix every blocker and major finding (and minor ones if trivial), keep the change focused, then finish with the full PR description again.\n\n${reviewText}`,
        appendRules,
        log,
        resume: outcome.sessionId,
      });
      record(outcome);
      await verify();
      await commitAll(
        `Address review: ${ticket.title}\n\nKancode ticket ${ticket.id}`
      );
    }

    // Commit, push, PR
    await log.phase('pushing', 'Avataan pull request');
    await push();

    const { owner, repo } = splitRepo(project.repoFullName);
    const octokit = installationOctokit(project.installationId);
    const body = `${outcome.summary || ticket.title}\n\n---\nKancode-tiketti: ${APP_URL}/?ticket=${ticket.id}`;
    let pull = await openPull(octokit, owner, repo, branch, ticket.prNumber);
    let created = false;
    if (!pull) {
      try {
        const { data: pr } = await octokit.pulls.create({
          owner,
          repo,
          head: branch,
          base: project.defaultBranch,
          title: ticket.title,
          body,
        });
        pull = { number: pr.number, html_url: pr.html_url };
        created = true;
      } catch (error) {
        pull = await openPull(octokit, owner, repo, branch, null);
        if (!pull) throw error;
      }
    }
    // Persist the number before anything else, so a crash cannot lose the link.
    await ticketRef.update({
      prNumber: pull.number,
      prUrl: pull.html_url,
      updatedAt: Date.now(),
    });
    if (!created && run.kind !== 'fix_ci') {
      await octokit.pulls.update({
        owner,
        repo,
        pull_number: pull.number,
        body,
      });
    }
    if (run.kind === 'fix_ci' && outcome.summary) {
      await addComment(db, ticket.id, 'agent', outcome.summary);
    }
    if (review) {
      await octokit.pulls
        .createReview({
          owner,
          repo,
          pull_number: pull.number,
          event: 'COMMENT',
          body: reviewText,
        })
        .catch(error =>
          log.add(
            'error',
            `Katselmoinnin julkaisu PR:ään epäonnistui: ${error instanceof Error ? error.message : error}`
          )
        );
      await addComment(db, ticket.id, 'agent', reviewText);
    }
    await ticketRef.update({
      status: 'review',
      ciState: 'pending',
      review,
      prNumber: pull.number,
      prUrl: pull.html_url,
      updatedAt: Date.now(),
    });
    log.add('status', `PR #${pull.number}: ${pull.html_url}`);
    await finishRun({
      status: 'succeeded',
      phase: 'done',
      summary: outcome.summary,
    });

    // Repos without CI merge now; with CI, the webhook takes it from here.
    await new Promise(resolve => setTimeout(resolve, 20000));
    await evaluateTicketCi(db, ticket.id).catch(error =>
      console.error('CI evaluation failed', error)
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await saveWip('ajo epäonnistui');
    log.add('error', message);
    await finishRun({ status: 'failed', error: message.slice(0, 2000) });
    await ticketRef.update({ status: 'failed', updatedAt: Date.now() });
    await addComment(
      db,
      run.ticketId,
      'system',
      `Agenttiajo epäonnistui:\n\n\`\`\`\n${message.slice(0, 1500)}\n\`\`\``
    );
  } finally {
    await log.flush();
    await ticketRef
      .get()
      .then(snap =>
        snap.get('currentRunId') === RUN_ID
          ? ticketRef.update({ currentRunId: null })
          : undefined
      )
      .catch(() => undefined);
    await dispatchQueuedRuns(db, startJob).catch(error =>
      console.error('Dispatch failed', error)
    );
  }
}

main().then(
  () => process.exit(0),
  error => {
    console.error(error);
    process.exit(1);
  }
);
