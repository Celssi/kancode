'use client';

import { Button, Text } from '@chakra-ui/react';
import type { Ticket } from '@shared/types';
import { chainRisk } from '@shared/splitChain';
import { useTickets } from '@/lib/firestore';
import { RiskPanel } from '@/components/RiskPanel';

/**
 * Split parts inherit risk from the parent; approval happens on the parent
 * ticket when the chain needs it.
 */
export function SplitChainRisk({
  ticket,
  onOpenParent,
}: {
  ticket: Ticket;
  onOpenParent: (ticketId: string) => void;
}) {
  const tickets = useTickets(ticket.projectId);
  const parentId = ticket.splitFromTicketId;
  const parent = parentId
    ? (tickets ?? []).find(t => t.id === parentId)
    : undefined;
  const risk = chainRisk(ticket, parent ?? null);
  if (!risk) return null;

  const panelTicket =
    parent && parent.status === 'needs_approval' ? parent : (parent ?? ticket);

  return (
    <>
      {parent ? (
        <Text fontSize="xs" color="fg.muted" mb={2}>
          Riskiarvio koskee koko pilkkoketjua.{' '}
          <Button
            variant="plain"
            size="xs"
            textDecoration="underline"
            onClick={() => onOpenParent(parent.id)}
          >
            Avaa päätiketti
          </Button>
        </Text>
      ) : null}
      <RiskPanel ticket={panelTicket} risk={risk} />
    </>
  );
}
