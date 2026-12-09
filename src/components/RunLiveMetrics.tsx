'use client';

import { Text } from '@chakra-ui/react';
import type { Run } from '@shared/types';
import { formatRunCostLabel } from '@shared/runCost';
import {
  formatTokPerSec,
  outputTokensPerSecond,
  turnsPerMinute,
} from '@/lib/runHistory';

/** Cost, turns and tok/s for a running or finished run. */
export function RunLiveMetrics({
  run,
  durationMs,
  running,
}: {
  run: Pick<Run, 'turns' | 'outputTokens' | 'costUsd' | 'runnerExecutor'>;
  durationMs: number;
  running: boolean;
}) {
  const tokRate = outputTokensPerSecond(run.outputTokens, durationMs);
  const turnRate = turnsPerMinute(run.turns, durationMs);
  const parts: string[] = [];
  if (running && run.turns > 0) parts.push(`${run.turns} kr`);
  if (running && turnRate != null) {
    parts.push(
      `${turnRate < 10 ? turnRate.toFixed(1) : Math.round(turnRate)} kr/min`
    );
  }
  if (tokRate != null) parts.push(formatTokPerSec(tokRate));
  const cost = formatRunCostLabel(run);
  if (cost) parts.push(cost);
  if (parts.length === 0) {
    if (!running) return null;
    return (
      <Text as="span" color="fg.subtle" fontSize="xs">
        {' '}
        · metriikat päivittyvät kun runner tallentaa tokenit
      </Text>
    );
  }
  return (
    <Text as="span" color="fg.muted">
      {' '}
      · {parts.join(' · ')}
    </Text>
  );
}
