import { enqueueRun, transitionTicket } from '../../shared/flow.ts';
import { runnerDeploymentEnv, createRunnerStarter } from '../../shared/jobs.ts';
import { dispatchQueuedRuns } from '../../shared/dispatch.ts';
import { continuationEnqueueOptions } from '../../shared/continuation.ts';
import { docOf } from '../../shared/firestore.ts';
import type { Ticket } from '../../shared/types.ts';
import { ollamaAutoRequeueMax } from '../../shared/ollamaTuning.ts';
import { isRetryableOllamaError } from './llmRetry.ts';
import { writeOwned, type RunContext } from './lifecycle.ts';
import { db } from './config.ts';
import type { AgentLimits } from './limits.ts';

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
  const env = runnerDeploymentEnv(process.env);
  const maxRequeue = ollamaAutoRequeueMax(env);
  const autoRetries = ticket.ollamaAutoRetries ?? 0;
  if (autoRetries >= maxRequeue) return false;

  await ctx.wip?.repo.saveWip(ticket, 'Ollama-katkos, uusi yritys jonossa');

  // Run and ticket in one transaction, only while the run is still ours.
  ctx.finishing = true;
  const owns = await writeOwned(ctx, {
    run: {
      status: 'failed',
      error: message.slice(0, 2000),
      summary: 'Ollama-katkos: automaattinen uudelleenyritys jonossa.',
      costUsd: ctx.totals.cost,
      turns: ctx.totals.turns,
      inputTokens: ctx.totals.inputTokens,
      outputTokens: ctx.totals.outputTokens,
      finishedAt: Date.now(),
    },
    ticket: { ollamaAutoRetries: autoRetries + 1, currentRunId: null },
  });
  if (!owns.ticket) {
    // Lost (nothing written), or a newer run owns the ticket: requeue nothing.
    ctx.lost = true;
    return true;
  }

  const context = [
    'Edellinen ajo katkesi Ollama-virheeseen. Jatka samaa branchia ja tiketin tavoitetta.',
    message.slice(0, 800),
  ].join('\n\n');
  const runId =
    ctx.run.kind === 'resume'
      ? await enqueueRun(db, ticket.id, 'resume', {
          restart: false,
          countsAttempt: false,
          context,
        })
      : await enqueueRun(
          db,
          ticket.id,
          'implement',
          continuationEnqueueOptions(ticket, context, {
            priorRunRiskApproved: ctx.run.riskApproved,
          })
        );

  if (!runId) {
    // The run is already closed above, so failRun would no longer write.
    await transitionTicket(
      db,
      ticket.id,
      { status: 'failed' },
      `Ollama katkaisi ajon, eikä uutta yritystä voitu lisätä jonoon:\n\n\`\`\`\n${message.slice(0, 1500)}\n\`\`\``
    );
    return true;
  }

  ctx.log.add(
    'status',
    `Automaattinen uudelleenyritys ${autoRetries + 1}/${maxRequeue} (ajo ${runId}).`
  );

  await transitionTicket(
    db,
    ticket.id,
    { status: 'todo' },
    `Ollama katkaisi ajon; uusi yritys jonossa (${autoRetries + 1}/${maxRequeue}).`
  );

  await dispatchQueuedRuns(db, createRunnerStarter(env), env);
  return true;
}
