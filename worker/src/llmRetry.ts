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

export function formatAgentErrors(errors: string[] | undefined): string {
  return (errors ?? []).join('\n').trim();
}
