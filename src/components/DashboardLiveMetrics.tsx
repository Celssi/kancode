'use client';

import { Box, Heading, Text } from '@chakra-ui/react';
import type { LlmProvider } from '@shared/types';
import { DashboardLiveTiles } from '@/components/DashboardLiveTiles';
import type { ActiveRunStats } from '@/lib/runHistory';

function liveIntro(
  ollama: boolean,
  age: number | null,
  staleSync: boolean
): string {
  const base = ollama
    ? 'Paikallinen Ollama ei välitä token-määriä Agent SDK:lle. Näet agenttivuorot ja lokin; tok/s toimii parhaiten pilvi-Claudella.'
    : 'Runner työntää metriikat Firestoreen noin minuutin välein. Tokenit päivittyvät myös streamin aikana.';
  const sync =
    age != null
      ? ` Viimeisin päivitys ${age} s sitten.`
      : ' Odottaa workerin ensimmäistä päivitystä.';
  const stale = staleSync
    ? ' Käynnistä uudelleen paikallinen worker (npm run runner:local), jos käytät vanhaa prosessia.'
    : '';
  return base + sync + stale;
}

export function DashboardLiveMetrics({
  live,
  metricsUpdatedAt,
  now,
  llmProvider,
}: {
  live: ActiveRunStats;
  metricsUpdatedAt: number | null;
  now: number;
  llmProvider: LlmProvider | null;
}) {
  if (live.count <= 0) return null;
  const ollama = llmProvider === 'ollama';
  const age =
    metricsUpdatedAt != null
      ? Math.max(0, Math.round((now - metricsUpdatedAt) / 1000))
      : null;
  const staleSync = age != null && age > 120;
  return (
    <Box>
      <Heading size="sm" mb={1}>
        Käynnissä nyt
      </Heading>
      <Text fontSize="xs" color="fg.subtle" mb={2}>
        {liveIntro(ollama, age, staleSync)}
      </Text>
      <DashboardLiveTiles live={live} ollama={ollama} />
    </Box>
  );
}
