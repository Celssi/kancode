'use client';

import { forwardRef, type HTMLAttributes } from 'react';
import { Badge, Box, HStack, Spinner, Text } from '@chakra-ui/react';
import { useDraggable } from '@dnd-kit/core';
import {
  LuCircleAlert,
  LuClock,
  LuGitPullRequest,
  LuImage,
  LuLock,
  LuMessageCircleQuestion,
  LuRocket,
  LuShieldAlert,
  LuLayers,
} from 'react-icons/lu';
import type { Ticket } from '@shared/types';
import { activeRunHeadline, type ActiveRunSlice } from '@shared/runDisplay';
import { isWaiting } from '@shared/dependencies';
import {
  hasCardBadges,
  isQueued,
  testGateVisible,
  RISK_COLOR,
  RISK_LABEL,
  timeAgo,
} from '@/lib/board';

const PRIORITY_STRIPE = {
  high: 'red.solid',
  normal: 'blue.solid',
  low: 'border.emphasized',
} as const;

function StatusBadge({
  ticket,
  activeRun,
}: {
  ticket: Ticket;
  activeRun?: ActiveRunSlice | null;
}) {
  if (isQueued(ticket)) {
    return (
      <Badge colorPalette="cyan" size="sm" gap={1}>
        <LuClock /> Jonossa
      </Badge>
    );
  }
  if (isWaiting(ticket)) {
    return (
      <Badge colorPalette="gray" size="sm" gap={1}>
        <LuLock /> Odottaa riippuvuuksia
      </Badge>
    );
  }
  if (ticket.status === 'in_progress' || activeRun?.status === 'running') {
    const line = activeRunHeadline(activeRun) ?? 'Agentti työssä';
    return (
      <Badge colorPalette="blue" size="sm" gap={1} maxW="full">
        <Spinner size="xs" />
        <Text as="span" truncate>
          {line}
        </Text>
      </Badge>
    );
  }
  if (ticket.status === 'needs_input') {
    return (
      <Badge colorPalette="orange" size="sm" gap={1}>
        <LuMessageCircleQuestion /> Odottaa vastaustasi
      </Badge>
    );
  }
  if (ticket.status === 'needs_approval') {
    return (
      <Badge colorPalette="orange" size="sm" gap={1}>
        <LuShieldAlert /> Odottaa lupaa
      </Badge>
    );
  }
  if (ticket.status === 'failed') {
    return (
      <Badge colorPalette="red" size="sm" gap={1}>
        <LuCircleAlert /> Epäonnistui
      </Badge>
    );
  }
  return null;
}

export function TicketCard({
  ticket,
  activeRun,
  projectName,
  onOpen,
}: {
  ticket: Ticket;
  activeRun?: ActiveRunSlice | null;
  projectName?: string;
  onOpen: (id: string) => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: ticket.id,
  });
  return (
    <CardFace
      ref={setNodeRef}
      ticket={ticket}
      activeRun={activeRun}
      projectName={projectName}
      placeholder={isDragging}
      onClick={() => onOpen(ticket.id)}
      {...listeners}
      {...attributes}
    />
  );
}

/** The card as it follows the pointer, drawn above the board. */
export function TicketCardOverlay({
  ticket,
  activeRun,
}: {
  ticket: Ticket;
  activeRun?: ActiveRunSlice | null;
}) {
  return <CardFace ticket={ticket} activeRun={activeRun} lifted />;
}

const BORDER_COLOR: Partial<Record<Ticket['status'], string>> = {
  needs_input: 'orange.emphasized',
  needs_approval: 'orange.emphasized',
  failed: 'red.emphasized',
};

const PR_COLOR: Record<Ticket['ciState'], string> = {
  none: 'gray',
  pending: 'gray',
  success: 'green',
  failure: 'red',
};

function PrBadge({ ticket }: { ticket: Ticket }) {
  if (!ticket.prNumber) return null;
  return (
    <Badge
      size="sm"
      variant="subtle"
      colorPalette={PR_COLOR[ticket.ciState]}
      gap={1}
    >
      <LuGitPullRequest /> #{ticket.prNumber}
      {ticket.ciState === 'pending' ? <Spinner size="xs" /> : null}
    </Badge>
  );
}

const DEPLOY_BADGE = {
  pending: { color: 'blue', text: 'Deploy' },
  success: { color: 'green', text: 'Deployattu' },
  failure: { color: 'red', text: 'Deploy epäonnistui' },
} as const;

/** A merged ticket's deploy: running, live or failed. */
function DeployBadge({ ticket }: { ticket: Ticket }) {
  const state = ticket.deploy?.state;
  if (!state || ticket.status !== 'done') return null;
  const { color, text } = DEPLOY_BADGE[state];
  return (
    <Badge size="sm" variant="subtle" colorPalette={color} gap={1}>
      <LuRocket /> {text}
      {state === 'pending' ? <Spinner size="xs" /> : null}
    </Badge>
  );
}

/** High and critical risk show on the card while the ticket is open. */
function SplitBadge({ ticket }: { ticket: Ticket }) {
  if (ticket.splitFromTicketId) {
    return (
      <Badge size="sm" variant="subtle" colorPalette="purple" gap={1}>
        <LuLayers /> Osa pilkosta
      </Badge>
    );
  }
  if ((ticket.splitIntoTicketIds?.length ?? 0) > 0) {
    return (
      <Badge size="sm" variant="subtle" colorPalette="purple" gap={1}>
        <LuLayers /> Pilkottu ({ticket.splitIntoTicketIds!.length})
      </Badge>
    );
  }
  return null;
}

function RiskBadge({ ticket }: { ticket: Ticket }) {
  const level = ticket.risk?.level;
  if (!level || level === 'low' || level === 'medium') return null;
  if (ticket.status === 'done') return null;
  return (
    <Badge size="sm" variant="subtle" colorPalette={RISK_COLOR[level]}>
      Riski: {RISK_LABEL[level]}
    </Badge>
  );
}

function ProjectBadge({ projectName }: { projectName: string }) {
  return (
    <Badge size="sm" variant="outline" colorPalette="purple">
      {projectName}
    </Badge>
  );
}

function Age({ ticket }: { ticket: Ticket }) {
  return (
    <Text fontSize="xs" color="fg.subtle" ms="auto" flexShrink={0}>
      {timeAgo(ticket.updatedAt)}
    </Text>
  );
}

function CardBadges({
  ticket,
  activeRun,
  projectName,
}: {
  ticket: Ticket;
  activeRun?: ActiveRunSlice | null;
  projectName?: string;
}) {
  const reviewBlocked = ticket.status === 'review' && ticket.review?.blocking;
  const images = ticket.attachments?.length ?? 0;
  return (
    <HStack mt={2} gap={1.5} flexWrap="wrap" align="center">
      {projectName ? <ProjectBadge projectName={projectName} /> : null}
      <StatusBadge ticket={ticket} activeRun={activeRun} />
      <PrBadge ticket={ticket} />
      <DeployBadge ticket={ticket} />
      <RiskBadge ticket={ticket} />
      <SplitBadge ticket={ticket} />
      {reviewBlocked ? (
        <Badge size="sm" colorPalette="orange" variant="subtle">
          Katselmointi: korjattavaa
        </Badge>
      ) : null}
      {testGateVisible(ticket) ? (
        <Badge size="sm" colorPalette="orange" variant="subtle">
          Testit: tarkistettava
        </Badge>
      ) : null}
      {images > 0 ? (
        <HStack gap={1} color="fg.muted" fontSize="xs">
          <LuImage /> {images}
        </HStack>
      ) : null}
      {(ticket.referenceRepos ?? []).map(repo => (
        <Badge key={repo} size="sm" variant="outline" title={repo}>
          {repo.split('/')[1] ?? repo}
        </Badge>
      ))}
      <Age ticket={ticket} />
    </HStack>
  );
}

function CardTitle({ ticket }: { ticket: Ticket }) {
  return (
    <Text
      fontWeight="medium"
      fontSize="sm"
      lineClamp={3}
      lineHeight="1.4"
      flex="1"
      minW={0}
    >
      {ticket.title}
    </Text>
  );
}

const CardFace = forwardRef<
  HTMLDivElement,
  {
    ticket: Ticket;
    activeRun?: ActiveRunSlice | null;
    projectName?: string;
    placeholder?: boolean;
    lifted?: boolean;
  } & Omit<HTMLAttributes<HTMLDivElement>, 'color'>
>(function CardFace(
  { ticket, activeRun, projectName, placeholder, lifted, ...rest },
  ref
) {
  const badges = hasCardBadges(ticket) || !!projectName;
  return (
    <Box
      ref={ref}
      {...rest}
      as="button"
      textAlign="left"
      w="full"
      bg="bg.panel"
      borderWidth="1px"
      borderColor={BORDER_COLOR[ticket.status] ?? 'border'}
      borderLeftWidth="3px"
      borderLeftColor={PRIORITY_STRIPE[ticket.priority]}
      borderRadius="xl"
      px={3}
      py={2.5}
      shadow={lifted ? 'xl' : 'xs'}
      opacity={placeholder ? 0.35 : 1}
      transform={lifted ? 'rotate(1.5deg)' : undefined}
      cursor={lifted ? 'grabbing' : 'pointer'}
      touchAction="manipulation"
      transition="border-color 0.15s, opacity 0.15s"
      _hover={{ borderColor: 'border.emphasized' }}
      _focusVisible={{ outline: '2px solid', outlineColor: 'purple.solid' }}
    >
      {badges ? (
        <>
          <CardTitle ticket={ticket} />
          <CardBadges
            ticket={ticket}
            activeRun={activeRun}
            projectName={projectName}
          />
        </>
      ) : (
        // Without badges, a row of its own for the age would leave an empty
        // band under the title; beside it, the title stays vertically centred.
        <HStack gap={2} align="center">
          <CardTitle ticket={ticket} />
          <Age ticket={ticket} />
        </HStack>
      )}
    </Box>
  );
});
