/**
 * Wraps an async task so calls never overlap: a call while it runs schedules
 * exactly one more run after it, however many calls came in meanwhile.
 */
export function coalesce(task: () => Promise<void>): () => Promise<void> {
  let running: Promise<void> | null = null;
  let again = false;

  async function loop(): Promise<void> {
    do {
      again = false;
      // react-doctor-disable-next-line react-doctor/async-await-in-loop
      await task();
    } while (again);
  }

  return () => {
    if (running) {
      again = true;
      return running;
    }
    running = loop().finally(() => {
      running = null;
    });
    return running;
  };
}
