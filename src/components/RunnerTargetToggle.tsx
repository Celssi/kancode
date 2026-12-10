'use client';

import { useState } from 'react';
import { Box, Button, HStack, Menu } from '@chakra-ui/react';
import { LuCloud, LuLaptop } from 'react-icons/lu';
import type { AppSettings } from '@shared/types';
import { onlineRunners, runTargetFor } from '@shared/llm';
import { useLocalRunners } from '@/lib/firestore';
import { useNow } from '@/hooks/useNow';
import { api } from '@/lib/apiClient';
import { showError } from '@/lib/notify';

type Target = 'cloud_run' | 'local';

/**
 * Where new and queued runs go, and a switch for it. `shown` is true while a
 * local runner is up, and while local is selected, so dead Macs can be
 * switched off. Any online machine may take a local run.
 */
function useRunnerTarget(settings: AppSettings) {
  const runners = useLocalRunners();
  const now = useNow(15_000);
  const [pending, setPending] = useState<Target | null>(null);
  const target = pending ?? runTargetFor(settings);
  const machines = onlineRunners(runners, now).length;
  const online = machines > 0;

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

  const localLabel = online
    ? machines > 1
      ? `Lokaali (${machines})`
      : 'Lokaali'
    : 'Lokaali (ei yhteyttä)';

  return {
    target,
    online,
    localLabel,
    busy: pending !== null,
    shown: online || target === 'local',
    select,
  };
}

/** Lokaali / Pilvi as a segmented toggle. */
export function RunnerTargetToggle({ settings }: { settings: AppSettings }) {
  const { target, online, localLabel, busy, shown, select } =
    useRunnerTarget(settings);
  if (!shown) return null;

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
      disabled={busy}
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
      {option('local', localLabel, <LuLaptop />)}
      {option('cloud_run', 'Pilvi', <LuCloud />)}
    </HStack>
  );
}

/** Lokaali / Pilvi as radio items in a menu, for narrow screens. */
export function RunnerTargetMenuItems({ settings }: { settings: AppSettings }) {
  const { target, localLabel, busy, shown, select } = useRunnerTarget(settings);
  if (!shown) return null;
  return (
    <Menu.RadioItemGroup
      value={target}
      onValueChange={e => void select(e.value as Target)}
    >
      <Menu.ItemGroupLabel>Ajot</Menu.ItemGroupLabel>
      <Menu.RadioItem value="local" disabled={busy}>
        <LuLaptop />
        <Menu.ItemText>{localLabel}</Menu.ItemText>
        <Menu.ItemIndicator />
      </Menu.RadioItem>
      <Menu.RadioItem value="cloud_run" disabled={busy}>
        <LuCloud />
        <Menu.ItemText>Pilvi</Menu.ItemText>
        <Menu.ItemIndicator />
      </Menu.RadioItem>
      <Menu.Separator />
    </Menu.RadioItemGroup>
  );
}
