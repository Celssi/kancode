/** One row of the Agent SDK modelUsage map (subset we persist). */
export type ModelUsageLine = {
  inputTokens: number;
  outputTokens: number;
  cacheReadInputTokens?: number;
  cacheCreationInputTokens?: number;
};

export interface TokenTotals {
  inputTokens: number;
  outputTokens: number;
}

/** Sums token counts across every model in a result's modelUsage. Pure. */
export function totalsFromModelUsage(
  usage: Record<string, ModelUsageLine> | undefined
): TokenTotals {
  if (!usage) return { inputTokens: 0, outputTokens: 0 };
  let inputTokens = 0;
  let outputTokens = 0;
  for (const line of Object.values(usage)) {
    inputTokens +=
      line.inputTokens +
      (line.cacheReadInputTokens ?? 0) +
      (line.cacheCreationInputTokens ?? 0);
    outputTokens += line.outputTokens;
  }
  return { inputTokens, outputTokens };
}

/** Usage on Messages API stream events (`message_start` / `message_delta`). */
export function usageFromStreamEvent(event: {
  type: string;
  usage?: unknown;
  message?: { usage?: unknown };
}): TokenTotals {
  if (event.type === 'message_start' && event.message?.usage) {
    return tokensFromApiUsage(event.message.usage);
  }
  if (event.type === 'message_delta' && event.usage) {
    return tokensFromApiUsage(event.usage);
  }
  return { inputTokens: 0, outputTokens: 0 };
}

/** Anthropic Messages API usage object from streamed assistant frames. */
export function tokensFromApiUsage(usage: unknown): TokenTotals {
  if (!usage || typeof usage !== 'object') {
    return { inputTokens: 0, outputTokens: 0 };
  }
  const u = usage as Record<string, number | undefined>;
  return {
    inputTokens:
      (u.input_tokens ?? 0) +
      (u.cache_read_input_tokens ?? 0) +
      (u.cache_creation_input_tokens ?? 0),
    outputTokens: u.output_tokens ?? 0,
  };
}
