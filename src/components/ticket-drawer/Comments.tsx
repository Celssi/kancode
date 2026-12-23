'use client';

import { useState } from 'react';
import { Box, Button, Stack, Text, Textarea } from '@chakra-ui/react';
import { LuSend } from 'react-icons/lu';
import type { Ticket } from '@shared/types';
import { formatDateTime } from '@/lib/board';
import { useComments } from '@/lib/firestore';
import { api } from '@/lib/apiClient';
import { toaster } from '@/components/ui/toaster-instance';
import { showError } from '@/lib/notify';
import { Markdown } from '@/components/Markdown';

const AUTHOR_LABEL = {
  user: 'Sinä',
  agent: 'Agentti',
  system: 'Kancode',
} as const;

export function Comments({ ticket }: { ticket: Ticket }) {
  const comments = useComments(ticket.id);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);

  const send = async () => {
    if (!text.trim()) return;
    setSending(true);
    try {
      const result = await api<{ resumed: boolean }>(
        `/api/tickets/${ticket.id}/answer`,
        {
          body: text,
        }
      );
      setText('');
      if (result.resumed) toaster.success({ title: 'Agentti jatkaa työtä' });
    } catch (error) {
      showError('Lähetys epäonnistui', error);
    } finally {
      setSending(false);
    }
  };

  return (
    <Stack gap={3}>
      {comments?.length === 0 ? (
        <Text fontSize="sm" color="fg.subtle">
          Ei kommentteja.
        </Text>
      ) : null}
      {comments?.map(comment => (
        <Box
          key={comment.id}
          bg={
            comment.author === 'user'
              ? 'purple.subtle'
              : comment.author === 'agent'
                ? 'bg.muted'
                : 'transparent'
          }
          borderWidth={comment.author === 'system' ? '1px' : 0}
          borderColor="border"
          borderRadius="lg"
          px={3}
          py={2}
        >
          <Text fontSize="xs" color="fg.muted" mb={1}>
            {AUTHOR_LABEL[comment.author]} · {formatDateTime(comment.createdAt)}
          </Text>
          <Markdown>{comment.body}</Markdown>
        </Box>
      ))}
      <Stack gap={2}>
        <Textarea
          value={text}
          onChange={e => setText(e.target.value)}
          placeholder={
            ticket.status === 'needs_input'
              ? 'Vastaa agentin kysymykseen…'
              : 'Kirjoita kommentti…'
          }
          autoresize
          minH="80px"
        />
        <Button
          alignSelf="flex-end"
          size="sm"
          colorPalette="purple"
          onClick={send}
          loading={sending}
        >
          <LuSend />{' '}
          {ticket.status === 'needs_input' ? 'Vastaa ja jatka' : 'Lähetä'}
        </Button>
      </Stack>
    </Stack>
  );
}
