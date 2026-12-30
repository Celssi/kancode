/**
 * Which checks to run on a verify attempt. The first attempt runs them all.
 * After a fix (`failedFirst`), the commands that failed run first and the
 * rest only once those pass, so a fix that did not work is caught without
 * waiting for the whole suite. Pure.
 */
export function checkBatches(
  commands: readonly string[],
  previouslyFailed: readonly string[],
  failedFirst: boolean,
): string[][] {
  if (!failedFirst || previouslyFailed.length === 0) return [[...commands]];
  const failedSet = new Set(previouslyFailed);
  const failed = commands.filter((command) => failedSet.has(command));
  const rest = commands.filter((command) => !failedSet.has(command));
  return [failed, rest].filter((batch) => batch.length > 0);
}
