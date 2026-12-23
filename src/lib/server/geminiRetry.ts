const RETRYABLE =
  /429|500|502|503|504|RESOURCE_EXHAUSTED|UNAVAILABLE|ECONNRESET|ETIMEDOUT/i;

export function isRetryableGeminiError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return RETRYABLE.test(message);
}

/** One retry on transient Vertex errors. */
export async function withGeminiRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (!isRetryableGeminiError(error)) throw error;
    await new Promise(resolve => setTimeout(resolve, 400));
    return fn();
  }
}
