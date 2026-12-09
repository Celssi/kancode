import { deploymentSummary, ollamaReachable } from '@/lib/server/deployment';
import { route } from '@/lib/server/route';

/** Deployment profile for the board (runner + LLM). */
export const GET = route({}, async () => {
  const summary = deploymentSummary();
  const reachable =
    summary.llmProvider === 'ollama' ? await ollamaReachable() : undefined;
  return { ...summary, ollamaReachable: reachable };
});
