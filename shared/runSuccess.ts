/** Finished runs that count as a success in stats summaries. Pure. */
export function finishedRunCountsAsSuccess(status: string): boolean {
  return (
    status === 'succeeded' ||
    status === 'needs_input' ||
    status === 'needs_approval'
  );
}
