/** Transient Vertex / Gemini errors worth one more agent attempt. Pure. */
export function isRetryableGeminiError(detail: string): boolean {
  if (!detail.trim()) return false;
  return /429|500|502|503|504|RESOURCE_EXHAUSTED|UNAVAILABLE|ECONNRESET|ETIMEDOUT/i.test(
    detail
  );
}

/** Ollama / llama-server flakes that are worth retrying without failing the run. */
export function isRetryableOllamaError(detail: string): boolean {
  if (!detail.trim()) return false;
  return (
    /invalid tool call arguments/i.test(detail) ||
    /unexpected end of JSON/i.test(detail) ||
    /llama-server returned/i.test(detail) ||
    /API Error:\s*500/i.test(detail) ||
    /error_during_execution/i.test(detail) ||
    /output token maximum/i.test(detail) ||
    /exceeded the \d+ output token/i.test(detail)
  );
}

/** Files the Read tool hands to the model as images, which text-only local models reject. Pure. */
export function isImagePath(path: string): boolean {
  return /\.(png|jpe?g|gif|webp|bmp)$/i.test(path.trim());
}

/** The local model got an image it cannot take; that conversation stays broken. Pure. */
export function isImageInputError(detail: string): boolean {
  return /image input is not supported|mmproj/i.test(detail);
}

export function formatAgentErrors(errors: string[] | undefined): string {
  return (errors ?? []).join('\n').trim();
}

/** Sent when a retry continues the conversation that broke off. */
export const RETRY_NUDGE =
  'Your previous response broke off because of a malformed tool call or a server error. Continue the task from where you stopped; your file changes so far are still in the working tree. Write files with the Write and Edit tools, and use Bash only for a short one-line command with no heredoc and no file contents. Keep every tool call argument short and valid JSON.';

/**
 * How retry `attempt` (1-based) of a prompt runs. The first attempt resumes
 * the session as it was before the prompt. Later attempts continue the
 * conversation that broke off, so the agent keeps what it already read and
 * the files it already changed. An image error starts clean at once: the
 * image stays in any resumed conversation. Pure.
 */
export function retryPlan(options: {
  attempt: number;
  prompt: string;
  before: string | null;
  failed: string | null;
  /** The last error came from an image in the conversation: start clean. */
  imageError?: boolean;
}): { resume: string | null; prompt: string } {
  const { attempt, prompt, before, failed } = options;
  if (attempt <= 1) return { resume: before, prompt };
  if (options.imageError) return { resume: null, prompt };
  if (failed) return { resume: failed, prompt: RETRY_NUDGE };
  return { resume: before, prompt };
}
