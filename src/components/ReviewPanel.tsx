'use client';

import { Badge, Box, Button, HStack, Stack, Text } from '@chakra-ui/react';
import { LuShieldAlert, LuShieldCheck, LuWrench } from 'react-icons/lu';
import type { ReviewSeverity, TicketReview } from '@shared/types';
import { timeAgo } from '@/lib/board';
import { api } from '@/lib/apiClient';
import { showError } from '@/lib/notify';
import { toaster } from '@/components/ui/toaster-instance';

const SEVERITY: Record<ReviewSeverity, { label: string; color: string }> = {
  blocker: { label: 'Estävä', color: 'red' },
  major: { label: 'Merkittävä', color: 'orange' },
  minor: { label: 'Pieni', color: 'yellow' },
  nit: { label: 'Kosmeettinen', color: 'gray' },
};

/**
 * The automated code review of the ticket's PR. With a blocking review and
 * no active run, the owner can send the findings to the agent on the same
 * branch; risk, CI state and the retry counts stay.
 */
export function ReviewPanel({
  review,
  ticketId,
  activeRun,
}: {
  review: TicketReview;
  ticketId: string;
  activeRun: boolean;
}) {
  const ok = !review.blocking;
  return (
    <Box
      borderWidth="1px"
      borderColor={ok ? 'green.muted' : 'orange.muted'}
      bg={ok ? 'green.subtle' : 'orange.subtle'}
      borderRadius="xl"
      p={3}
      mb={5}
    >
      <HStack justify="space-between" mb={1.5} gap={2}>
        <HStack
          gap={2}
          color={ok ? 'green.fg' : 'orange.fg'}
          fontWeight="semibold"
          fontSize="sm"
        >
          {ok ? <LuShieldCheck /> : <LuShieldAlert />}
          {ok ? 'Katselmointi hyväksyi' : 'Katselmointi: muutoksia tarvitaan'}
        </HStack>
        <Text fontSize="xs" color="fg.muted">
          {review.rounds > 1 ? `${review.rounds} kierrosta · ` : ''}
          {timeAgo(review.createdAt)}
        </Text>
      </HStack>
      <Text fontSize="sm" color="fg.muted">
        {review.summary}
      </Text>
      {!ok ? (
        <Stack gap={2} mt={1.5}>
          <Text fontSize="xs" color="orange.fg">
            Automaattinen merge on estetty. Tarkista PR ja mergeä käsin tai aja
            agentti uudelleen.
          </Text>
          {!activeRun ? (
            <Button
              size="xs"
              variant="outline"
              colorPalette="orange"
              alignSelf="flex-start"
              onClick={async () => {
                try {
                  await api(`/api/tickets/${ticketId}/address-review`, {});
                  toaster.success({
                    title: 'Katselmoinnin löydökset lähetetty agentille',
                  });
                } catch (error) {
                  showError('Löydösten lähetys epäonnistui', error);
                }
              }}
            >
              <LuWrench /> Korjaa löydökset
            </Button>
          ) : null}
        </Stack>
      ) : null}
      {review.findings.length > 0 ? (
        <Stack gap={2} mt={3}>
          {review.findings.map(finding => (
            <Box
              key={`${finding.severity}:${finding.file}:${finding.line}:${finding.issue}`}
              bg="bg.panel"
              borderRadius="lg"
              px={3}
              py={2}
              fontSize="sm"
            >
              <HStack gap={2} mb={0.5} flexWrap="wrap">
                <Badge
                  size="sm"
                  colorPalette={SEVERITY[finding.severity].color}
                >
                  {SEVERITY[finding.severity].label}
                </Badge>
                {finding.file ? (
                  <Text
                    fontFamily="mono"
                    fontSize="xs"
                    color="fg.muted"
                    truncate
                  >
                    {finding.file}
                    {finding.line ? `:${finding.line}` : ''}
                  </Text>
                ) : null}
              </HStack>
              <Text>{finding.issue}</Text>
              {finding.suggestion ? (
                <Text color="fg.muted" fontSize="xs" mt={0.5}>
                  ↳ {finding.suggestion}
                </Text>
              ) : null}
            </Box>
          ))}
        </Stack>
      ) : null}
    </Box>
  );
}
