'use client';

import {
  Box,
  Button,
  Grid,
  HStack,
  Spinner,
  Stack,
  Text,
} from '@chakra-ui/react';
import {
  LuBell,
  LuCircle,
  LuCircleCheck,
  LuCircleDashed,
  LuCircleDot,
  LuCircleX,
} from 'react-icons/lu';
import {
  ticketProgress,
  type ProgressStep,
  type ProgressStepState,
} from '@shared/progress';
import type { Run, Ticket } from '@shared/types';
import { formatDateTime, formatShortDateTime } from '@/lib/board';
import { showError } from '@/lib/notify';
import { enablePush } from '@/lib/push';
import { usePushState } from '@/lib/usePushState';
import { toaster } from '@/components/ui/toaster-instance';

const BAR_COLOR: Record<ProgressStepState, string> = {
  done: 'green.solid',
  current: 'blue.solid',
  failed: 'red.solid',
  upcoming: 'bg.emphasized',
  skipped: 'bg.emphasized',
};

const TEXT_COLOR: Record<ProgressStepState, string> = {
  done: 'fg',
  current: 'fg',
  failed: 'red.fg',
  upcoming: 'fg.subtle',
  skipped: 'fg.subtle',
};

const STATE_TEXT: Record<ProgressStepState, string> = {
  done: 'valmis',
  current: 'käynnissä',
  failed: 'epäonnistui',
  upcoming: 'tulossa',
  skipped: 'ei tietoa',
};

function StepIcon({ step }: { step: ProgressStep }) {
  switch (step.state) {
    case 'done':
      return <LuCircleCheck />;
    case 'failed':
      return <LuCircleX />;
    case 'current':
      return step.id === 'deploy' ? <Spinner size="xs" /> : <LuCircleDot />;
    case 'skipped':
      return <LuCircleDashed />;
    case 'upcoming':
      return <LuCircle />;
  }
}

function Step({ step }: { step: ProgressStep }) {
  return (
    <Stack
      gap={1}
      minW={0}
      aria-current={step.state === 'current' ? 'step' : undefined}
      aria-label={`${step.label}: ${STATE_TEXT[step.state]}`}
    >
      <Box h="6px" borderRadius="full" bg={BAR_COLOR[step.state]} />
      <HStack
        gap={1}
        fontSize="xs"
        fontWeight={step.state === 'current' ? 'semibold' : 'medium'}
        color={TEXT_COLOR[step.state]}
        minW={0}
      >
        <Box flexShrink={0} display="inline-flex">
          <StepIcon step={step} />
        </Box>
        <Text truncate>{step.label}</Text>
      </HStack>
      {step.detail ? (
        <Text fontSize="2xs" color="fg.muted" lineClamp={2}>
          {step.detail}
        </Text>
      ) : null}
      {step.at ? (
        <Text fontSize="2xs" color="fg.subtle" title={formatDateTime(step.at)}>
          {formatShortDateTime(step.at)}
        </Text>
      ) : null}
    </Stack>
  );
}

/**
 * Offers notifications while the deploy is still ahead. Permission is
 * asked only when the user presses the button.
 */
function NotifyButton() {
  const [state, setState] = usePushState();
  if (state !== 'off') return null;
  const enable = async () => {
    try {
      const next = await enablePush();
      setState(next);
      if (next === 'on') {
        toaster.success({ title: 'Saat ilmoituksen, kun deploy valmistuu' });
      } else if (next === 'denied') {
        toaster.info({ title: 'Ilmoitukset estetty selaimen asetuksissa' });
      }
    } catch (error) {
      showError('Ilmoitusten asetus epäonnistui', error);
    }
  };
  return (
    <Button size="xs" variant="ghost" alignSelf="flex-start" onClick={enable}>
      <LuBell /> Ilmoita, kun deploy valmistuu
    </Button>
  );
}

/** Steps a ticket goes through, from planning to deploy. */
export function TicketProgress({
  ticket,
  activeRun,
}: {
  ticket: Ticket;
  activeRun?: Run | null;
}) {
  const steps = ticketProgress({
    ...ticket,
    activeRun: activeRun ?? undefined,
  });
  const deploy = steps.find(step => step.id === 'deploy');
  const deployAhead =
    ticket.status !== 'backlog' &&
    ticket.status !== 'todo' &&
    (deploy?.state === 'upcoming' || deploy?.state === 'current');
  return (
    <Stack gap={2} mb={4}>
      <Grid
        as="ol"
        aria-label="Tiketin eteneminen"
        templateColumns={`repeat(${steps.length}, minmax(0, 1fr))`}
        gap={1.5}
        listStyleType="none"
      >
        {steps.map(step => (
          <Box as="li" key={step.id} minW={0}>
            <Step step={step} />
          </Box>
        ))}
      </Grid>
      {deployAhead ? <NotifyButton /> : null}
    </Stack>
  );
}
