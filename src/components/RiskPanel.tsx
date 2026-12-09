'use client';

import { useState } from 'react';
import {
  Badge,
  Box,
  Button,
  HStack,
  List,
  Stack,
  Text,
  Textarea,
} from '@chakra-ui/react';
import { LuShieldAlert, LuShieldCheck } from 'react-icons/lu';
import type { Ticket, TicketRisk } from '@shared/types';
import { api } from '@/lib/apiClient';
import { RISK_COLOR, RISK_LABEL, timeAgo } from '@/lib/board';
import { showError } from '@/lib/notify';
import { Markdown } from '@/components/Markdown';
import { toaster } from '@/components/ui/toaster-instance';

const DECISION_TEXT = {
  approved: 'Hyväksytty',
  rejected: 'Hylätty',
} as const;

/** Approve or reject a risk assessment that is waiting for the owner. */
function Decision({ ticketId }: { ticketId: string }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'approve' | 'reject' | null>(null);
  const decide = async (approve: boolean) => {
    setBusy(approve ? 'approve' : 'reject');
    try {
      await api(`/api/tickets/${ticketId}/risk`, { approve, note });
      toaster.success({
        title: approve ? 'Hyväksytty – agentti jatkaa' : 'Hylätty',
      });
    } catch (error) {
      showError('Päätös epäonnistui', error);
    } finally {
      setBusy(null);
    }
  };
  return (
    <Stack gap={2} mt={3}>
      <Textarea
        size="sm"
        placeholder="Huomio agentille (valinnainen)"
        aria-label="Huomio agentille"
        value={note}
        onChange={e => setNote(e.target.value)}
      />
      <HStack gap={2}>
        <Button
          size="sm"
          colorPalette="purple"
          loading={busy === 'approve'}
          disabled={busy !== null}
          onClick={() => decide(true)}
        >
          <LuShieldCheck /> Hyväksy ja jatka
        </Button>
        <Button
          size="sm"
          variant="outline"
          loading={busy === 'reject'}
          disabled={busy !== null}
          onClick={() => decide(false)}
        >
          Hylkää
        </Button>
      </HStack>
    </Stack>
  );
}

/** The ticket's risk assessment, with the decision when one is needed. */
export function RiskPanel({
  ticket,
  risk,
}: {
  ticket: Ticket;
  risk: TicketRisk;
}) {
  const waiting = ticket.status === 'needs_approval';
  const color = RISK_COLOR[risk.level];
  return (
    <Box
      borderWidth="1px"
      borderColor={`${color}.muted`}
      bg={waiting ? `${color}.subtle` : undefined}
      borderRadius="xl"
      p={3}
      mb={5}
    >
      <HStack justify="space-between" mb={1.5} gap={2}>
        <HStack gap={2} fontWeight="semibold" fontSize="sm">
          <LuShieldAlert />
          Riskiarvio
          <Badge colorPalette={color} size="sm">
            {RISK_LABEL[risk.level]}
          </Badge>
          {risk.decision ? (
            <Badge size="sm" variant="outline">
              {DECISION_TEXT[risk.decision]}
            </Badge>
          ) : null}
        </HStack>
        <Text fontSize="xs" color="fg.muted">
          {timeAgo(risk.assessedAt)}
        </Text>
      </HStack>
      <Text fontSize="sm">{risk.summary}</Text>
      {risk.factors.length > 0 ? (
        <List.Root fontSize="sm" color="fg.muted" mt={2} ps={4}>
          {risk.factors.map(factor => (
            <List.Item key={factor}>{factor}</List.Item>
          ))}
        </List.Root>
      ) : null}
      <details>
        <Box
          as="summary"
          fontSize="sm"
          fontWeight="medium"
          mt={2}
          cursor="pointer"
        >
          Suunnitelma
        </Box>
        <Box mt={2} fontSize="sm">
          <Markdown>{risk.plan}</Markdown>
        </Box>
      </details>
      {waiting && (ticket.splitProposal?.length ?? 0) > 0 ? (
        <Box mt={3}>
          <Text fontSize="sm" fontWeight="medium">
            Agentti ehdottaa pilkkomista {ticket.splitProposal?.length} osaan
          </Text>
          <List.Root as="ol" fontSize="sm" color="fg.muted" mt={1} ps={4}>
            {ticket.splitProposal?.map(part => (
              <List.Item key={part.title}>{part.title}</List.Item>
            ))}
          </List.Root>
          <Text fontSize="xs" color="fg.muted" mt={1}>
            Hyväksyntä luo osat ja ajaa ne järjestyksessä samaan pull
            requestiin.
          </Text>
        </Box>
      ) : null}
      {waiting ? (
        <>
          <Text fontSize="xs" color="fg.muted" mt={3}>
            Riski ylittää projektin rajan, joten agentti ei ole vielä muuttanut
            koodia.
          </Text>
          <Decision ticketId={ticket.id} />
        </>
      ) : null}
    </Box>
  );
}
