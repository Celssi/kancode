import { enqueueRun, transitionTicket } from '../../shared/flow.ts';
import { runnerDeploymentEnv, createRunnerStarter } from '../../shared/jobs.ts';
import { dispatchQueuedRuns } from '../../shared/dispatch.ts';
import { docOf } from '../../shared/firestore.ts';
import type { Ticket } from '../../shared/types.ts';
import { isRetryableOllamaError } from './llmRetry.ts';
import type { RunContext } from './lifecycle.ts';
import { finishRun } from './lifecycle.ts';
import { db } from './config.ts';
import type { AgentLimits } from './limits.ts';

/** Automatic re-queues after transient Ollama errors (does not use MAX_ATTEMPTS). */
export const MAX_OLLAMA_AUTO_REQUEUE = 5;

/**
 * Ends this run as failed and queues a fresh implement run when the model
 * flaked (tool JSON, 500, output cap). Returns true when re-queued.
 */
export async function tryRequeueAfterOllamaFlake(
  ctx: RunContext,
  message: string,
  limits: AgentLimits
): Promise<boolean> {
  if (limits.llm.provider !== 'ollama' || !isRetryableOllamaError(message)) {
    return false;
  }
  const ticketSnap = await ctx.ticketRef.get();
  const ticket = docOf<Ticket>(ticketSnap);
  const autoRetries = ticket.ollamaAutoRetries ?? 0;
  if (autoRetries >= MAX_OLLAMA_AUTO_REQUEUE) return false;

  await ctx.wip?.repo.saveWip(ticket, 'Ollama-katkos, uusi yritys jonossa');

  await finishRun(ctx, {
    status: 'failed',
    error: message.slice(0, 2000),
    summary: 'Ollama-katkos: automaattinen uudelleenyritys jonossa.',
  });

  await ctx.ticketRef.update({
    ollamaAutoRetries: autoRetries + 1,
    currentRunId: null,
    updatedAt: Date.now(),
  });

  const env = runnerDeploymentEnv(process.env);
  const approved =
    ticket.risk?.decision === 'approved' ||
    (ticket.risk != null && ctx.run.riskApproved);
  const runId = await enqueueRun(
    db,
    ticket.id,
    ctx.run.kind === 'resume' ? 'resume' : 'implement',
    {
      context: [
        'Edellinen ajo katkesi Ollama-virheeseen. Jatka samaa branchia ja tiketin tavoitetta.',
        message.slice(0, 800),
      ].join('\n\n'),
      countsAttempt: false,
      ...(approved ? { riskApproved: true } : {}),
    },
    env
  );

  if (!runId) return false;

  ctx.log.add(
    'status',
    `Automaattinen uudelleenyritys ${autoRetries + 1}/${MAX_OLLAMA_AUTO_REQUEUE} (ajo ${runId}).`
  );

  await transitionTicket(
    db,
    ticket.id,
    { status: 'todo' },
    `Ollama katkaisi ajon; uusi yritys jonossa (${autoRetries + 1}/${MAX_OLLAMA_AUTO_REQUEUE}).`
  );

  await dispatchQueuedRuns(db, createRunnerStarter(env), env);
  return true;
}
