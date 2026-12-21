'use client';

import { SimpleGrid } from '@chakra-ui/react';
import { DashboardTile } from '@/components/ui/dashboard-tile';
import {
  formatTokPerSec,
  formatTokenCount,
  type ActiveRunStats,
} from '@/lib/runHistory';
import { formatUsd } from '@/lib/stats';

export function DashboardLiveTiles({
  live,
  ollama,
}: {
  live: ActiveRunStats;
  ollama: boolean;
}) {
  // The cost tile shows only with a cost; all tiles fit one row on desktop.
  const tiles = live.costUsd > 0 ? 5 : 4;
  return (
    <SimpleGrid columns={{ base: 2, md: 3, lg: tiles }} gap={3}>
      <DashboardTile label="Agenttiajoja" value={String(live.count)} />
      <DashboardTile
        label={ollama ? 'Agenttivuorot' : 'Agenttikierrokset'}
        value={live.turns > 0 ? String(live.turns) : '—'}
        hint={
          live.turns <= 0
            ? 'Päivittyy kun SDK lähettää vastauksia (vaatii päivitetyn runnerin)'
            : ollama
              ? 'Ylä-tason assistant-viestejä tässä ajossa'
              : undefined
        }
      />
      <DashboardTile
        label="Output-tokenit"
        value={
          live.outputTokens > 0 ? formatTokenCount(live.outputTokens) : '—'
        }
        hint={
          live.outputTokens <= 0 && ollama
            ? 'Ei saatavilla Ollama-profiilissa'
            : live.outputTokens <= 0
              ? 'Täyttyy kun runner tallentaa tokenit'
              : undefined
        }
      />
      <DashboardTile
        label="Output tok/s"
        value={
          live.outputTokPerSec != null
            ? formatTokPerSec(live.outputTokPerSec)
            : '—'
        }
        hint={
          ollama
            ? 'Vaatii token-luvut (pilvi-Gemini)'
            : 'Käynnissä olevien ajojen keskinopeus'
        }
      />
      {live.costUsd > 0 ? (
        <DashboardTile label="Kustannus" value={formatUsd(live.costUsd)} />
      ) : null}
    </SimpleGrid>
  );
}
