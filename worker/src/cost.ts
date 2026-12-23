/** Approximate Vertex list prices used for run budgets, USD per million tokens. */
const RATES: Record<string, { input: number; output: number }> = {
  'gemini-4-argon': { input: 2, output: 12 },
  'gemini-3.8-flash': { input: 0.3, output: 2.5 },
  'gemini-3.5-flash': { input: 0.3, output: 2.5 },
  'gemini-3.5-flash-lite': { input: 0.1, output: 0.4 },
};

const DEFAULT_RATES = { input: 2, output: 12 };

export function ratesForModel(model: string): {
  input: number;
  output: number;
} {
  return RATES[model] ?? DEFAULT_RATES;
}

export function billedOutputTokens(usage: {
  candidatesTokenCount?: number;
  thoughtsTokenCount?: number;
}): number {
  return (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0);
}

export function estimateCost(
  model: string,
  inputTokens: number,
  outputTokens: number
): number {
  const rates = ratesForModel(model);
  return (inputTokens * rates.input + outputTokens * rates.output) / 1e6;
}

export function overBudget(
  remainingBudgetUsd: number | undefined,
  costUsd: number
): boolean {
  return (
    typeof remainingBudgetUsd === 'number' &&
    remainingBudgetUsd >= 0 &&
    costUsd >= remainingBudgetUsd
  );
}
