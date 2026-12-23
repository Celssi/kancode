'use client';

import { Badge, Box, HStack, Spinner } from '@chakra-ui/react';
import { LuCircleCheck, LuCircleX, LuGitPullRequest } from 'react-icons/lu';
import type { Ticket } from '@shared/types';
import { TicketRunTarget } from '@/components/TicketRunTarget';
import { STATUS_COLOR, STATUS_LABEL } from '@/lib/board';

const CI_LABEL = {
  none: 'Ei CI:tä',
  pending: 'CI käynnissä',
  success: 'CI ok',
  failure: 'CI epäonnistui',
} as const;

const CI_ICON = {
  none: null,
  pending: <Spinner size="xs" />,
  success: <LuCircleCheck />,
  failure: <LuCircleX />,
} as const;

const CI_COLOR = {
  none: 'gray',
  pending: 'yellow',
  success: 'green',
  failure: 'red',
} as const;

/** Status, priority and PR/CI as one row of matching chips. */
export function TicketMeta({
  ticket,
  queued,
}: {
  ticket: Ticket;
  queued: boolean;
}) {
  const status = queued ? 'Jonossa' : STATUS_LABEL[ticket.status];
  const color = queued ? 'cyan' : STATUS_COLOR[ticket.status];
  return (
    <HStack gap={1.5} flexWrap="wrap">
      <Badge size="md" variant="subtle" colorPalette={color} gap={1.5}>
        <Box boxSize="6px" borderRadius="full" bg={`${color}.solid`} />
        {status}
      </Badge>
      <TicketRunTarget ticket={ticket} />
      {ticket.priority !== 'normal' ? (
        <Badge
          size="md"
          variant="subtle"
          colorPalette={ticket.priority === 'high' ? 'red' : 'gray'}
        >
          {ticket.priority === 'high' ? 'Kiireellinen' : 'Matala prioriteetti'}
        </Badge>
      ) : null}
      {ticket.prUrl && ticket.prNumber ? (
        <Badge
          asChild
          size="md"
          variant="subtle"
          colorPalette={CI_COLOR[ticket.ciState]}
          gap={1.5}
          title={`${CI_LABEL[ticket.ciState]} – avaa GitHubissa`}
          _hover={{ textDecoration: 'underline' }}
        >
          <a href={ticket.prUrl} target="_blank" rel="noreferrer">
            <LuGitPullRequest />
            PR #{ticket.prNumber}
            {CI_ICON[ticket.ciState] ? (
              <>
                <Box as="span" opacity={0.5}>
                  ·
                </Box>
                {CI_ICON[ticket.ciState]}
                {CI_LABEL[ticket.ciState]}
              </>
            ) : null}
          </a>
        </Badge>
      ) : null}
    </HStack>
  );
}
