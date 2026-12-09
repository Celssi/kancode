'use client';

import { Box, Heading, SimpleGrid, Text } from '@chakra-ui/react';
import { DashboardTile } from '@/components/ui/dashboard-tile';
import {
  formatDuration,
  formatTokPerSec,
  formatTokenCount,
  type FinishedRunStats,
} from '@/lib/runHistory';
import { formatUsd } from '@/lib/stats';

export function DashboardStats24h({ stats }: { stats: FinishedRunStats }) {
  const empty = stats.count <= 0;
  return (
    <Box>
      <Heading size="sm" mb={1}>
        Agenttimetriikat (24 h)
      </Heading>
      {empty ? (
        <Text fontSize="sm" color="fg.subtle" mb={2}>
          Ei vielä valmistuneita ajoja vuorokauden aikana. Kun ensimmäinen ajo
          valmistuu, kustannus ja nopeus näkyvät tässä.
        </Text>
      ) : null}
      <SimpleGrid columns={{ base: 2, md: 3, lg: 6 }} gap={3}>
        <DashboardTile
          label="Kustannus"
          value={stats.costUsd > 0 ? formatUsd(stats.costUsd) : '—'}
          hint={
            stats.costUsd <= 0
              ? 'Paikallinen Ollama ei raportoi hintaa'
              : undefined
          }
        />
        <DashboardTile
          label="Output-tokenit"
          value={
            stats.outputTokens > 0 ? formatTokenCount(stats.outputTokens) : '—'
          }
          hint={
            stats.outputTokens <= 0
              ? 'Vanhoissa ajoissa ei token-tietoja'
              : undefined
          }
        />
        <DashboardTile
          label="Mediaani nopeus"
          value={
            stats.medianOutputTokPerSec != null
              ? formatTokPerSec(stats.medianOutputTokPerSec)
              : '—'
          }
          hint="Output tok/s valmiissa ajoissa"
        />
        <DashboardTile label="Agenttikierrokset" value={String(stats.turns)} />
        <DashboardTile
          label="Keskimääräinen kesto"
          value={
            stats.medianDurationMs != null
              ? formatDuration(stats.medianDurationMs)
              : '—'
          }
        />
        <DashboardTile
          label="Onnistumisaste"
          value={
            stats.successRate != null
              ? `${Math.round(stats.successRate * 100)} %`
              : '—'
          }
        />
      </SimpleGrid>
    </Box>
  );
}
