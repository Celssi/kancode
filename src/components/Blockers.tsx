'use client';

import { useState } from 'react';
import {
  Badge,
  Button,
  HStack,
  IconButton,
  Menu,
  Portal,
  Stack,
  Text,
} from '@chakra-ui/react';
import { LuLink, LuPlus, LuX } from 'react-icons/lu';
import type { Ticket } from '@shared/types';
import { MAX_BLOCKERS } from '@shared/dependencies';
import { api } from '@/lib/apiClient';
import { STATUS_COLOR, STATUS_LABEL } from '@/lib/board';
import { useTickets } from '@/lib/firestore';
import { showError } from '@/lib/notify';

/**
 * The tickets this one waits on. Starting a ticket with unfinished
 * blockers parks it in Todo; it starts when the last one is done.
 */
export function Blockers({
  ticket,
  locked,
  onOpenTicket,
}: {
  ticket: Ticket;
  locked: boolean;
  onOpenTicket?: (ticketId: string) => void;
}) {
  const tickets = useTickets(ticket.projectId);
  const [saving, setSaving] = useState(false);
  const ids = ticket.blockedBy ?? [];
  const byId = new Map((tickets ?? []).map(t => [t.id, t]));
  const blockers = ids.flatMap(id => byId.get(id) ?? []);
  const chosen = new Set(ids);
  const candidates = (tickets ?? [])
    .filter(t => t.id !== ticket.id && !chosen.has(t.id))
    .filter(t => t.status !== 'done')
    .toSorted((a, b) => b.createdAt - a.createdAt);

  const save = async (next: string[]) => {
    setSaving(true);
    try {
      await api(
        `/api/tickets/${ticket.id}/blockers`,
        { blockedBy: next },
        'PUT'
      );
    } catch (error) {
      showError('Riippuvuuden tallennus epäonnistui', error);
    } finally {
      setSaving(false);
    }
  };

  if (blockers.length === 0 && locked) return null;

  return (
    <Stack gap={2} mt={6}>
      <HStack justify="space-between">
        <Text fontSize="sm" fontWeight="semibold">
          Riippuu tiketeistä {blockers.length ? `(${blockers.length})` : ''}
        </Text>
        {!locked && ids.length < MAX_BLOCKERS && candidates.length > 0 ? (
          <Menu.Root positioning={{ placement: 'bottom-end' }}>
            <Menu.Trigger asChild>
              <Button size="xs" variant="outline" loading={saving}>
                <LuPlus /> Lisää
              </Button>
            </Menu.Trigger>
            <Portal>
              <Menu.Positioner>
                <Menu.Content maxH="60dvh" overflowY="auto" maxW="sm">
                  {candidates.map(candidate => (
                    <Menu.Item
                      key={candidate.id}
                      value={candidate.id}
                      onClick={() => save([...ids, candidate.id])}
                    >
                      <Text truncate flex={1}>
                        {candidate.title}
                      </Text>
                      <Badge
                        size="xs"
                        colorPalette={STATUS_COLOR[candidate.status]}
                      >
                        {STATUS_LABEL[candidate.status]}
                      </Badge>
                    </Menu.Item>
                  ))}
                </Menu.Content>
              </Menu.Positioner>
            </Portal>
          </Menu.Root>
        ) : null}
      </HStack>
      {blockers.map(blocker => (
        <HStack key={blocker.id} gap={1}>
          <Button
            variant="outline"
            size="sm"
            flex={1}
            justifyContent="flex-start"
            h="auto"
            py={2}
            px={3}
            onClick={() => onOpenTicket?.(blocker.id)}
            disabled={!onOpenTicket}
          >
            <HStack gap={2} w="full" minW={0}>
              <LuLink />
              <Text fontSize="sm" truncate flex={1} textAlign="left">
                {blocker.title}
              </Text>
              <Badge size="sm" colorPalette={STATUS_COLOR[blocker.status]}>
                {STATUS_LABEL[blocker.status]}
              </Badge>
            </HStack>
          </Button>
          {!locked ? (
            <IconButton
              aria-label={`Poista riippuvuus ${blocker.title}`}
              size="sm"
              variant="ghost"
              disabled={saving}
              onClick={() => save(ids.filter(id => id !== blocker.id))}
            >
              <LuX />
            </IconButton>
          ) : null}
        </HStack>
      ))}
      {blockers.length === 0 ? (
        <Text fontSize="xs" color="fg.subtle">
          Agentti aloittaa vasta, kun riippuvuudet ovat valmiita.
        </Text>
      ) : null}
    </Stack>
  );
}
