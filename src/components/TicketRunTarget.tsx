'use client';

import { useState } from 'react';
import { Badge, Menu, Portal } from '@chakra-ui/react';
import { LuCheck, LuCloud, LuLaptop, LuRoute } from 'react-icons/lu';
import type { Ticket } from '@shared/types';
import { api } from '@/lib/apiClient';
import { showError } from '@/lib/notify';

type Target = NonNullable<Ticket['runnerTarget']> | null;

const OPTIONS: { value: Target; label: string; hint: string }[] = [
  { value: null, label: 'Oletus', hint: 'Seuraa Lokaali / Pilvi -kytkintä' },
  { value: 'cloud_run', label: 'Pilvi', hint: 'Aina Cloud Runissa' },
  { value: 'local', label: 'Lokaali', hint: 'Aina lokaalilla koneella' },
];

/**
 * The ticket's own run target as a chip: Oletus follows the board toggle,
 * Pilvi / Lokaali pin this ticket (and its split parts) there.
 */
export function TicketRunTarget({ ticket }: { ticket: Ticket }) {
  const [pending, setPending] = useState<Target | undefined>(undefined);
  const target =
    pending === undefined ? (ticket.runnerTarget ?? null) : pending;

  const select = async (next: Target) => {
    if (next === target) return;
    setPending(next);
    try {
      await api(`/api/tickets/${ticket.id}/target`, { target: next });
    } catch (error) {
      showError('Ajokohteen vaihto epäonnistui', error);
    } finally {
      setPending(undefined);
    }
  };

  return (
    <Menu.Root>
      <Menu.Trigger asChild>
        <Badge
          as="button"
          size="md"
          variant={target ? 'subtle' : 'outline'}
          colorPalette={target ? 'purple' : 'gray'}
          gap={1.5}
          cursor="pointer"
          title="Mihin tämän tiketin ajot menevät"
          aria-label="Ajokohde"
          opacity={pending === undefined ? 1 : 0.6}
        >
          {target === 'cloud_run' ? (
            <LuCloud />
          ) : target === 'local' ? (
            <LuLaptop />
          ) : (
            <LuRoute />
          )}
          {target === 'cloud_run'
            ? 'Pilvi'
            : target === 'local'
              ? 'Lokaali'
              : 'Ajokohde: oletus'}
        </Badge>
      </Menu.Trigger>
      <Portal>
        <Menu.Positioner>
          <Menu.Content>
            {OPTIONS.map(option => (
              <Menu.Item
                key={option.label}
                value={option.label}
                onClick={() => void select(option.value)}
                flexDirection="column"
                alignItems="start"
                gap={0}
              >
                <span>
                  {option.value === target ? <LuCheck /> : null} {option.label}
                </span>
                <Menu.ItemCommand ms={0} fontSize="xs">
                  {option.hint}
                </Menu.ItemCommand>
              </Menu.Item>
            ))}
          </Menu.Content>
        </Menu.Positioner>
      </Portal>
    </Menu.Root>
  );
}
