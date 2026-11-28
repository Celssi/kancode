'use client';

import { useState } from 'react';
import {
  Button,
  Center,
  Checkbox,
  HStack,
  Input,
  Spinner,
  Stack,
  Text,
} from '@chakra-ui/react';
import type { Ticket, TicketDraft } from '@shared/types';
import { api } from '@/lib/apiClient';
import { showError } from '@/lib/notify';
import { AppDialog } from '@/components/ui/app-dialog';
import { toaster } from '@/components/ui/toaster-instance';

interface Part extends TicketDraft {
  /** Position in the proposal; the list is never reordered. */
  id: number;
  chosen: boolean;
}

/** The proposed parts: each can be left out and its title edited. */
function Parts({
  ticketId,
  drafts,
  onDone,
}: {
  ticketId: string;
  drafts: TicketDraft[];
  onDone: () => void;
}) {
  const [parts, setParts] = useState<Part[]>(() =>
    drafts.map((draft, id) => ({ ...draft, id, chosen: true }))
  );
  const [saving, setSaving] = useState(false);
  const chosen = parts.filter(part => part.chosen && part.title.trim());
  const change = (id: number, patch: Partial<Part>) =>
    setParts(list =>
      list.map(part => (part.id === id ? { ...part, ...patch } : part))
    );

  const create = async () => {
    setSaving(true);
    try {
      await api(`/api/tickets/${ticketId}/split/apply`, {
        tickets: chosen.map(({ title, description, priority }) => ({
          title: title.trim(),
          description,
          priority,
        })),
      });
      toaster.success({ title: `${chosen.length} tikettiä backlogiin` });
      onDone();
    } catch (error) {
      showError('Tikettien luonti epäonnistui', error);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Stack gap={4}>
      <Text fontSize="sm" color="fg.muted">
        Valitut osat luodaan backlogiin tässä järjestyksessä. Alkuperäinen
        tiketti jää ennalleen.
      </Text>
      {parts.map(part => (
        <HStack key={part.id} align="start">
          <Checkbox.Root
            mt={2}
            checked={part.chosen}
            onCheckedChange={e =>
              change(part.id, { chosen: e.checked === true })
            }
          >
            <Checkbox.HiddenInput />
            <Checkbox.Control aria-label={`Valitse osa ${part.id + 1}`} />
          </Checkbox.Root>
          <Stack gap={1} flex="1" minW={0}>
            <Input
              size="sm"
              aria-label={`Osan ${part.id + 1} otsikko`}
              value={part.title}
              onChange={e => change(part.id, { title: e.target.value })}
            />
            <Text fontSize="xs" color="fg.muted" lineClamp={3}>
              {part.description}
            </Text>
          </Stack>
        </HStack>
      ))}
      <Button
        colorPalette="purple"
        alignSelf="end"
        disabled={chosen.length === 0}
        loading={saving}
        onClick={create}
      >
        Luo valitut ({chosen.length})
      </Button>
    </Stack>
  );
}

export function SplitTicketDialog({
  ticket,
  open,
  drafts,
  onClose,
}: {
  ticket: Ticket;
  open: boolean;
  /** Null while Claude is still proposing. */
  drafts: TicketDraft[] | null;
  onClose: () => void;
}) {
  return (
    <AppDialog
      open={open}
      onClose={onClose}
      size="lg"
      title={`Pilko: ${ticket.title}`}
    >
      {drafts ? (
        <Parts ticketId={ticket.id} drafts={drafts} onDone={onClose} />
      ) : (
        <Center py={10} flexDirection="column" gap={3}>
          <Spinner />
          <Text fontSize="sm" color="fg.muted">
            Claude pilkkoo tikettiä…
          </Text>
        </Center>
      )}
    </AppDialog>
  );
}
