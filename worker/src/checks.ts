import { readFile, rm, writeFile } from 'node:fs/promises';
import { VERIFY_RETRIES } from './config.ts';
import { checkBatches } from './checkBatches.ts';
import { readSetupFingerprint, setupStampPath } from './localCache.ts';
import type { EventLog } from './events.ts';
import { fixChecksPrompt } from './prompt.ts';
import type { RepoSession } from './repo.ts';
import type { AgentSession } from './session.ts';
import { sh } from './shell.ts';
import type { Project, Ticket } from '../../shared/types.ts';

/**
 * Runs the project's setup commands. Failures do not stop the run; their
 * output tail goes to the agent so it can deal with them. With `cache`
 * (a kept checkout), setup is skipped when the commands and lock files are
 * the same as at the last fully successful setup.
 */
export async function runSetup(
  commands: string[],
  cwd: string,
  log: EventLog,
  options: { cache?: boolean } = {}
): Promise<string> {
  if (commands.length === 0) return '';
  const fingerprint = options.cache
    ? await readSetupFingerprint(cwd, commands)
    : null;
  if (fingerprint) {
    const stamp = await readFile(setupStampPath(cwd), 'utf8').catch(() => '');
    if (stamp.trim() === fingerprint) {
      log.add(
        'status',
        'Setup ohitettiin: riippuvuudet ennallaan (välimuisti)'
      );
      return '';
    }
  }
  await log.phase('setup', 'Asennetaan riippuvuudet');
  let setupLog = '';
  for (const command of commands) {
    log.add('tool', `$ ${command}`);
    // Setup steps depend on each other (install before build).
    // react-doctor-disable-next-line react-doctor/async-await-in-loop
    const result = await sh(command, { cwd });
    if (result.code !== 0) {
      setupLog += `$ ${command} (exit ${result.code})\n${result.output.slice(-2000)}\n`;
      log.add('error', `Asennus epäonnistui: ${command}`);
    }
  }
  if (fingerprint) {
    // Only a clean setup may be skipped next time.
    await (
      setupLog
        ? rm(setupStampPath(cwd), { force: true })
        : writeFile(setupStampPath(cwd), fingerprint)
    ).catch(() => {});
  }
  return setupLog;
}

interface CheckFailure {
  command: string;
  output: string;
}

/** Runs the test commands one by one; returns the failures. */
async function runTests(
  commands: string[],
  cwd: string,
  log: EventLog
): Promise<CheckFailure[]> {
  const failures: CheckFailure[] = [];
  for (const command of commands) {
    log.add('tool', `$ ${command}`);
    // Checks share the working tree and caches, so they run in order.
    // react-doctor-disable-next-line react-doctor/async-await-in-loop
    const result = await sh(command, { cwd });
    if (result.code !== 0) {
      failures.push({
        command,
        output: `$ ${command} (exit ${result.code})\n${result.output.slice(-4000)}`,
      });
    }
  }
  return failures;
}

/** Runs the batches in order and stops at the first batch with failures. */
async function runBatches(
  batches: string[][],
  cwd: string,
  log: EventLog
): Promise<CheckFailure[]> {
  for (const batch of batches) {
    // A later batch only matters once the earlier one passes.
    // react-doctor-disable-next-line react-doctor/async-await-in-loop
    const failures = await runTests(batch, cwd, log);
    if (failures.length > 0) return failures;
  }
  return [];
}

/**
 * The project's own checks must pass. On failure the work is saved and the
 * agent gets the output to fix it, up to VERIFY_RETRIES times.
 */
export async function verify(options: {
  project: Project;
  ticket: Ticket;
  repo: RepoSession;
  session: AgentSession;
  log: EventLog;
  /** Rerun failed checks first after a fix (local runs). */
  failedFirst?: boolean;
}): Promise<void> {
  const { project, ticket, repo, session, log } = options;
  if (project.testCommands.length === 0) return;
  let previouslyFailed: string[] = [];
  for (let attempt = 0; attempt <= VERIFY_RETRIES; attempt++) {
    await log.phase('verifying', 'Ajetaan testit');
    const batches = checkBatches(
      project.testCommands,
      previouslyFailed,
      options.failedFirst ?? false
    );
    // Each attempt checks the agent's latest fix.
    // react-doctor-disable-next-line react-doctor/async-await-in-loop
    const failures = await runBatches(batches, repo.dir, log);
    if (failures.length === 0) {
      log.add('status', 'Testit menivät läpi');
      return;
    }
    previouslyFailed = failures.map(failure => failure.command);
    const outputs = failures.map(failure => failure.output);
    await repo.saveWip(ticket, 'testit epäonnistuivat');
    if (attempt === VERIFY_RETRIES) {
      throw new Error(
        `Testit epäonnistuvat edelleen:\n${outputs.join('\n').slice(-3000)}`
      );
    }
    log.add('error', 'Testit epäonnistuivat – agentti korjaa');
    await session.prompt(fixChecksPrompt(outputs));
  }
}
