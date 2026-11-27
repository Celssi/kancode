import { VERIFY_RETRIES } from './config.ts';
import type { EventLog } from './events.ts';
import { fixChecksPrompt } from './prompt.ts';
import type { RepoSession } from './repo.ts';
import type { AgentSession } from './session.ts';
import { sh } from './shell.ts';
import type { Project, Ticket } from '../../shared/types.ts';

/**
 * Runs the project's setup commands. Failures do not stop the run; their
 * output tail goes to the agent so it can deal with them.
 */
export async function runSetup(
  commands: string[],
  cwd: string,
  log: EventLog
): Promise<string> {
  if (commands.length === 0) return '';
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
  return setupLog;
}

/** Runs the test commands one by one; returns the failures' output. */
async function runTests(
  commands: string[],
  cwd: string,
  log: EventLog
): Promise<string[]> {
  const failures: string[] = [];
  for (const command of commands) {
    log.add('tool', `$ ${command}`);
    // Checks share the working tree and caches, so they run in order.
    // react-doctor-disable-next-line react-doctor/async-await-in-loop
    const result = await sh(command, { cwd });
    if (result.code !== 0) {
      failures.push(
        `$ ${command} (exit ${result.code})\n${result.output.slice(-4000)}`
      );
    }
  }
  return failures;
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
}): Promise<void> {
  const { project, ticket, repo, session, log } = options;
  if (project.testCommands.length === 0) return;
  for (let attempt = 0; attempt <= VERIFY_RETRIES; attempt++) {
    await log.phase('verifying', 'Ajetaan testit');
    // Each attempt checks the agent's latest fix.
    // react-doctor-disable-next-line react-doctor/async-await-in-loop
    const failures = await runTests(project.testCommands, repo.dir, log);
    if (failures.length === 0) {
      log.add('status', 'Testit menivät läpi');
      return;
    }
    await repo.saveWip(ticket, 'testit epäonnistuivat');
    if (attempt === VERIFY_RETRIES) {
      throw new Error(
        `Testit epäonnistuvat edelleen:\n${failures.join('\n').slice(-3000)}`
      );
    }
    log.add('error', 'Testit epäonnistuivat – agentti korjaa');
    await session.prompt(fixChecksPrompt(failures));
  }
}
