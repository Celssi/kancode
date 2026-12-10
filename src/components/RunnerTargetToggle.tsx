'use client';

import { useState } from 'react';
import { Box, Button, HStack } from '@chakra-ui/react';
import { LuCloud, LuLaptop } from 'react-icons/lu';
import type { AppSettings } from '@shared/types';
import { onlineRunners, runTargetFor } from '@shared/llm';
import { useLocalRunners } from '@/lib/firestore';
import { useNow } from '@/hooks/useNow';
import { api } from '@/lib/apiClient';
import { showError } from '@/lib/notify';

type Target = 'cloud_run' | 'local';

/**
 * Lokaali / Pilvi: where new and queued runs go. Shown while a local runner
 * is up, and while it is selected, so dead Macs can be switched off. Any
 * online machine may take a local run.
 */
export function RunnerTargetToggle({ settings }: { settings: AppSettings }) {
  const runners = useLocalRunners();
  const now = useNow(15_000);
  const [pending, setPending] = useState<Target | null>(null);
  const target = pending ?? runTargetFor(settings);
  const machines = onlineRunners(runners, now).length;
  const online = machines > 0;
  if (!online && target !== 'local') return null;

  const select = async (next: Target) => {
    if (next === target) return;
    setPending(next);
    try {
      await api('/api/settings', { runnerTarget: next });
    } catch (error) {
      showError('Ajokohteen vaihto epäonnistui', error);
    } finally {
      setPending(null);
    }
  };

  const option = (value: Target, label: string, icon: React.ReactNode) => (
    <Button
      size="sm"
      variant={target === value ? 'solid' : 'ghost'}
      colorPalette={
        target === value
          ? value === 'local' && !online
            ? 'orange'
            : 'purple'
          : 'gray'
      }
      onClick={() => void select(value)}
      disabled={pending !== null}
      borderRadius="sm"
      aria-pressed={target === value}
    >
      {icon}
      <Box as="span" display={{ base: 'none', sm: 'inline' }}>
        {label}
      </Box>
    </Button>
  );

  return (
    <HStack
      gap={0}
      borderWidth="1px"
      borderRadius="md"
      p="2px"
      title={
        online
          ? 'Mihin uudet ja jonossa olevat ajot menevät'
          : 'Lokaali ei vastaa – ajot odottavat jonossa'
      }
    >
      {option(
        'local',
        online
          ? machines > 1
            ? `Lokaali (${machines})`
            : 'Lokaali'
          : 'Lokaali (ei yhteyttä)',
        <LuLaptop />
      )}
      {option('cloud_run', 'Pilvi', <LuCloud />)}
    </HStack>
  );
}
