import type { Run } from './types.ts';

/**
 * Prompt text when the ticket branch already has commits.
 * A failed previous run is an unfinished attempt; anything else is work to extend.
 */
export function continuationNote(input: {
  commitsAhead: number;
  previous: Pick<Run, 'status' | 'error' | 'summary'> | null;
}): string | null {
  if (input.commitsAhead <= 0) return null;
  const previous = input.previous;
  const detail = [previous?.summary, previous?.error]
    .map(part => part?.trim() ?? '')
    .filter(part => part.length > 0)
    .join('\n\n')
    .slice(0, 2000);
  const unfinished = previous?.status === 'failed';
  const lead = unfinished
    ? `This branch already has ${input.commitsAhead} commit(s) from an unfinished attempt. Continue that work. Do not revert it unless it is wrong.`
    : `This branch already has ${input.commitsAhead} commit(s) for this ticket. Continue from that work and change only what the ticket still needs.`;
  if (!detail) return lead;
  const label = unfinished
    ? 'The previous run ended with:'
    : 'Notes from the previous run:';
  return `${lead}\n\n${label}\n\n${detail}`;
}
