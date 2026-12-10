'use client';

import {
  Badge,
  Box,
  Heading,
  HStack,
  SimpleGrid,
  Stack,
  Text,
} from '@chakra-ui/react';
import { LuCloud, LuLaptop } from 'react-icons/lu';
import { PHASE_LABEL } from '@/lib/board';
import { phaseIndex, PHASE_TRACK, type MachineView } from '@/lib/machines';
import type { QueueEntry } from '@/lib/queue';
import {
  formatDuration,
  formatTokPerSec,
  formatTokenCount,
  outputTokensPerSecond,
} from '@/lib/runHistory';
import { formatUsd } from '@/lib/stats';

/** Card colour per state: working, idle, offline. */
function machineState(machine: MachineView) {
  if (machine.running.some(entry => !entry.stale)) {
    return { label: 'Työssä', palette: 'purple' } as const;
  }
  if (machine.online && machine.problems.length > 0) {
    return { label: 'Ei valmis', palette: 'orange' } as const;
  }
  if (machine.online) return { label: 'Vapaana', palette: 'green' } as const;
  return { label: 'Ei yhteyttä', palette: 'gray' } as const;
}

/** What an idle card says: offline, not ready (and why) or waiting. */
function idleText(machine: MachineView): string {
  if (!machine.online) return 'Kone ei vastaa.';
  if (machine.problems.length > 0) {
    return `Ei ota ajoja: ${machine.problems.join(' ')}`;
  }
  return 'Odottaa seuraavaa ajoa.';
}

function machineName(machine: MachineView): string {
  if (machine.kind === 'cloud') return 'Pilvi';
  return machine.id === 'local' ? 'Lokaali (vanha)' : machine.id;
}

/** The run's phases as a dot track; done dots filled, the current one pulses. */
function PhaseTrack({ entry }: { entry: QueueEntry }) {
  const current = phaseIndex(entry.run.phase);
  return (
    <HStack gap={0} aria-label={PHASE_LABEL[entry.run.phase]} w="full">
      {PHASE_TRACK.map((phase, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <HStack key={phase} gap={0} flex={i === 0 ? '0 0 auto' : 1}>
            {i > 0 ? (
              <Box
                h="2px"
                flex={1}
                bg={done || active ? 'purple.solid' : 'border'}
              />
            ) : null}
            <Box
              title={PHASE_LABEL[phase]}
              boxSize={active ? '12px' : '8px'}
              borderRadius="full"
              bg={done || active ? 'purple.solid' : 'bg.muted'}
              borderWidth={done || active ? 0 : '1px'}
              animation={
                active && !entry.stale ? 'pulse 1.6s ease-in-out infinite' : ''
              }
              flexShrink={0}
            />
          </HStack>
        );
      })}
    </HStack>
  );
}

function RunningRow({
  entry,
  title,
  onOpen,
}: {
  entry: QueueEntry;
  title: string;
  onOpen: () => void;
}) {
  const rate = outputTokensPerSecond(entry.run.outputTokens, entry.elapsedMs);
  return (
    <Stack
      as="button"
      onClick={onOpen}
      gap={2}
      textAlign="left"
      borderRadius="md"
      bg="bg.subtle"
      px={3}
      py={2}
      _hover={{ bg: 'bg.muted' }}
    >
      <Text fontSize="sm" fontWeight="medium" lineClamp={1}>
        {title}
      </Text>
      <PhaseTrack entry={entry} />
      <HStack justify="space-between" fontSize="xs" color="fg.muted">
        <Text>
          {entry.stale ? 'Ei tilapäivityksiä' : PHASE_LABEL[entry.run.phase]}
        </Text>
        <Text>
          {formatDuration(entry.elapsedMs)}
          {entry.run.turns ? ` · ${entry.run.turns} kierrosta` : ''}
          {rate != null ? ` · ${formatTokPerSec(rate)}` : ''}
        </Text>
      </HStack>
    </Stack>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Box>
      <Text fontSize="xs" color="fg.muted">
        {label}
      </Text>
      <Text fontSize="sm" fontWeight="semibold">
        {value}
      </Text>
    </Box>
  );
}

/** The node's 24 h numbers: runs, success, speed, output, cost or turns. */
function MachineStats({ machine }: { machine: MachineView }) {
  const { stats } = machine;
  return (
    <SimpleGrid columns={3} gap={2}>
      <Stat label="Ajot" value={String(stats.count)} />
      <Stat
        label="Onnistui"
        value={
          stats.successRate != null
            ? `${Math.round(stats.successRate * 100)} %`
            : '—'
        }
      />
      <Stat
        label="Kesto (med.)"
        value={
          stats.medianDurationMs != null
            ? formatDuration(stats.medianDurationMs)
            : '—'
        }
      />
      <Stat
        label="Nopeus (med.)"
        value={
          stats.medianOutputTokPerSec != null
            ? formatTokPerSec(stats.medianOutputTokPerSec)
            : '—'
        }
      />
      <Stat
        label="Output"
        value={
          stats.outputTokens > 0 ? formatTokenCount(stats.outputTokens) : '—'
        }
      />
      <Stat
        label={machine.kind === 'cloud' ? 'Kustannus' : 'Kierrokset'}
        value={
          machine.kind === 'cloud'
            ? stats.costUsd > 0
              ? formatUsd(stats.costUsd)
              : '—'
            : String(stats.turns)
        }
      />
    </SimpleGrid>
  );
}

function MachineCard({
  machine,
  titleOf,
  onOpenRun,
}: {
  machine: MachineView;
  titleOf: (ticketId: string) => string;
  onOpenRun: (entry: QueueEntry) => void;
}) {
  const state = machineState(machine);
  const percent = Math.round(machine.utilization * 100);
  return (
    <Stack
      gap={3}
      borderWidth="1px"
      borderRadius="lg"
      p={4}
      bg="bg"
      borderColor={state.palette === 'purple' ? 'purple.muted' : 'border'}
      opacity={machine.online ? 1 : 0.7}
    >
      <HStack justify="space-between">
        <HStack gap={2} minW={0}>
          <Box color={`${state.palette}.fg`}>
            {machine.kind === 'cloud' ? <LuCloud /> : <LuLaptop />}
          </Box>
          <Text fontWeight="semibold" truncate>
            {machineName(machine)}
          </Text>
        </HStack>
        <Badge colorPalette={state.palette} variant="subtle">
          {state.label}
        </Badge>
      </HStack>

      {machine.running.length > 0 ? (
        <Stack gap={2}>
          {machine.running.map(entry => (
            <RunningRow
              key={entry.run.id}
              entry={entry}
              title={titleOf(entry.run.ticketId)}
              onOpen={() => onOpenRun(entry)}
            />
          ))}
        </Stack>
      ) : (
        <Text
          fontSize="sm"
          color={machine.problems.length > 0 ? 'orange.fg' : 'fg.subtle'}
        >
          {idleText(machine)}
        </Text>
      )}

      <Box>
        <HStack justify="space-between" fontSize="xs" color="fg.muted" mb={1}>
          <Text>Käyttöaste 24 h</Text>
          <Text>{percent} %</Text>
        </HStack>
        <Box h="6px" bg="bg.muted" borderRadius="full" overflow="hidden">
          <Box
            h="full"
            w={`${percent}%`}
            bg={`${state.palette}.solid`}
            borderRadius="full"
            transition="width 0.6s ease"
          />
        </Box>
      </Box>

      <MachineStats machine={machine} />
    </Stack>
  );
}

/** Every node (cloud and local machines): what it runs now and its 24 h stats. */
export function DashboardMachines({
  machines,
  titleOf,
  onOpenRun,
}: {
  machines: MachineView[];
  titleOf: (ticketId: string) => string;
  onOpenRun: (entry: QueueEntry) => void;
}) {
  return (
    <Box>
      <Heading size="sm" mb={3}>
        Koneet
      </Heading>
      <SimpleGrid columns={{ base: 1, md: 2, lg: 3 }} gap={3}>
        {machines.map(machine => (
          <MachineCard
            key={machine.id}
            machine={machine}
            titleOf={titleOf}
            onOpenRun={onOpenRun}
          />
        ))}
      </SimpleGrid>
    </Box>
  );
}
