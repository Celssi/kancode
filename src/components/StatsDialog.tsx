'use client';

import { useMemo, useState } from 'react';
import {
  Box,
  Button,
  Center,
  Field,
  Heading,
  HStack,
  Input,
  SimpleGrid,
  Spinner,
  Stack,
  Stat,
  Table,
  Text,
} from '@chakra-ui/react';
import type { AppSettings, Project, RunKind } from '@shared/types';
import { api } from '@/lib/apiClient';
import { RUN_KIND_LABEL } from '@/lib/board';
import { useRecentRuns, useTicketsById } from '@/lib/firestore';
import { showError } from '@/lib/notify';
import {
  formatStatsDuration,
  formatUsd,
  statsSince,
  summarizeRuns,
  type RunStats,
} from '@/lib/stats';
import { AppDialog } from '@/components/ui/app-dialog';
import { toaster } from '@/components/ui/toaster-instance';

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <Stat.Root borderWidth="1px" borderRadius="md" p={3}>
      <Stat.Label>{label}</Stat.Label>
      <Stat.ValueText fontSize="xl">{value}</Stat.ValueText>
    </Stat.Root>
  );
}

function CostTable({
  title,
  rows,
}: {
  title: string;
  rows: { id: string; name: string; costUsd: number; runs: number }[];
}) {
  if (rows.length === 0) return null;
  return (
    <Box>
      <Heading size="sm" mb={2}>
        {title}
      </Heading>
      <Table.Root size="sm">
        <Table.Body>
          {rows.map(row => (
            <Table.Row key={row.id}>
              <Table.Cell>{row.name}</Table.Cell>
              <Table.Cell textAlign="end" color="fg.muted">
                {row.runs} ajoa
              </Table.Cell>
              <Table.Cell textAlign="end">{formatUsd(row.costUsd)}</Table.Cell>
            </Table.Row>
          ))}
        </Table.Body>
      </Table.Root>
    </Box>
  );
}

function Summary({
  stats,
  projectName,
  ticketName,
}: {
  stats: RunStats;
  projectName: (id: string) => string;
  ticketName: (id: string, projectId: string) => string;
}) {
  const kinds = Object.entries(stats.byKind)
    .map(([kind, count]) => `${RUN_KIND_LABEL[kind as RunKind]} ${count}`)
    .join(' · ');
  return (
    <Stack gap={5}>
      <SimpleGrid columns={{ base: 2, md: 3 }} gap={3}>
        <Tile label="Tänään" value={formatUsd(stats.spentTodayUsd)} />
        <Tile label="Tässä kuussa" value={formatUsd(stats.spentMonthUsd)} />
        <Tile label="30 päivää" value={formatUsd(stats.spent30dUsd)} />
        <Tile
          label="Onnistuneet"
          value={
            stats.successRate === null
              ? '–'
              : `${Math.round(stats.successRate * 100)} %`
          }
        />
        <Tile
          label="Ajon mediaanikesto"
          value={
            stats.medianDurationMs === null
              ? '–'
              : formatStatsDuration(stats.medianDurationMs)
          }
        />
        <Tile label="Valmiit ajot" value={String(stats.finished)} />
      </SimpleGrid>
      {kinds ? (
        <Text fontSize="sm" color="fg.muted">
          30 päivän ajot: {kinds}
        </Text>
      ) : null}
      <CostTable
        title="Projektit (30 pv)"
        rows={stats.byProject.map(line => ({
          ...line,
          name: projectName(line.id),
        }))}
      />
      <CostTable
        title="Kalleimmat tiketit (30 pv)"
        rows={stats.topTickets.map(line => ({
          ...line,
          name: ticketName(line.id, line.projectId),
        }))}
      />
    </Stack>
  );
}

function BudgetForm({ settings }: { settings: AppSettings }) {
  const [value, setValue] = useState(
    settings.monthlyBudgetUsd ? String(settings.monthlyBudgetUsd) : ''
  );
  const [saving, setSaving] = useState(false);
  const save = async () => {
    const n = Number(value.replace(',', '.'));
    const monthlyBudgetUsd = value.trim() && n > 0 ? n : null;
    setSaving(true);
    try {
      await api('/api/settings', { monthlyBudgetUsd });
      toaster.success({ title: 'Kuukausibudjetti tallennettu' });
    } catch (error) {
      showError('Tallennus epäonnistui', error);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Field.Root>
      <Field.Label>Kuukausibudjetti ($)</Field.Label>
      <HStack w="full">
        <Input
          inputMode="decimal"
          placeholder="Ei rajaa"
          value={value}
          onChange={e => setValue(e.target.value)}
        />
        <Button onClick={save} loading={saving}>
          Tallenna
        </Button>
      </HStack>
      <Field.HelperText>
        Kun kuun ajot ovat maksaneet tämän verran, uudet ajot jäävät jonoon.
        Käynnissä olevat ajot viedään loppuun.
      </Field.HelperText>
    </Field.Root>
  );
}

export function StatsDialog({
  open,
  onClose,
  projects,
  settings,
}: {
  open: boolean;
  onClose: () => void;
  projects: Project[];
  settings: AppSettings;
}) {
  // The parent remounts the dialog on every opening, so "now" is fresh.
  // The query stays while the dialog closes, so its numbers do not blink.
  const [now] = useState(() => Date.now());
  const runs = useRecentRuns(statsSince(now));
  const stats = useMemo(
    () => (runs ? summarizeRuns(runs, now) : null),
    [runs, now]
  );
  const projectNames = useMemo(
    () => new Map(projects.map(p => [p.id, p.name])),
    [projects]
  );
  const topTickets = useTicketsById(
    stats?.topTickets.map(line => line.id) ?? []
  );
  const ticketNames = useMemo(
    () => new Map((topTickets ?? []).map(t => [t.id, t.title])),
    [topTickets]
  );

  return (
    <AppDialog open={open} onClose={onClose} size="lg" title="Tilastot">
      <Stack gap={6}>
        {stats ? (
          <Summary
            stats={stats}
            projectName={id => projectNames.get(id) ?? 'Poistettu projekti'}
            ticketName={(id, projectId) =>
              ticketNames.get(id) ??
              (topTickets === null
                ? '…'
                : `Poistettu tiketti (${projectNames.get(projectId) ?? 'projekti'})`)
            }
          />
        ) : (
          <Center py={8}>
            <Spinner />
          </Center>
        )}
        <BudgetForm settings={settings} />
      </Stack>
    </AppDialog>
  );
}
