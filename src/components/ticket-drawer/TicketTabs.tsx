'use client';

import { Badge, HStack, Separator, Tabs, Text } from '@chakra-ui/react';
import type { Project, Run, Ticket } from '@shared/types';
import { isQueued, testGateVisible } from '@/lib/board';
import { useComments, useRuns, useTickets } from '@/lib/firestore';
import { Markdown } from '@/components/Markdown';
import { ReviewPanel } from '@/components/ReviewPanel';
import { TestGatePanel } from '@/components/TestGatePanel';
import { RunHistory } from '@/components/RunLog';
import { Blockers } from '@/components/Blockers';
import { SplitTicketLinks } from '@/components/SplitTicketLinks';
import { SplitChainRisk } from '@/components/SplitChainRisk';
import { chainRisk } from '@shared/splitChain';
import { RiskPanel } from '@/components/RiskPanel';
import { RiskAssessingBanner } from '@/components/RiskAssessingBanner';
import { Comments } from './Comments';
import { AttachmentsSection } from './AttachmentsSection';
import { Editor } from './Editor';

function CountBadge({ count }: { count: number | undefined }) {
  return count ? <Badge size="xs">{count}</Badge> : null;
}

function ReferenceBadges({ ticket }: { ticket: Ticket }) {
  const repos = ticket.referenceRepos ?? [];
  if (repos.length === 0) return null;
  return (
    <HStack gap={1.5} flexWrap="wrap">
      {repos.map(repo => (
        <Badge key={repo} size="sm" variant="subtle">
          {repo}
        </Badge>
      ))}
    </HStack>
  );
}

/** The ticket's own risk, or the split chain's risk from the parent. */
function RiskSection({
  ticket,
  run,
  onOpenTicket,
}: {
  ticket: Ticket;
  run: Run | null;
  onOpenTicket: (ticketId: string) => void;
}) {
  const tickets = useTickets(ticket.projectId);
  const parent = ticket.splitFromTicketId
    ? (tickets ?? []).find(t => t.id === ticket.splitFromTicketId)
    : undefined;
  const assessingRisk =
    !chainRisk(ticket, parent ?? null) && run?.activity === 'risk_assessment';
  return (
    <>
      {assessingRisk ? <RiskAssessingBanner /> : null}
      {ticket.risk && !ticket.splitFromTicketId ? (
        <RiskPanel ticket={ticket} risk={ticket.risk} />
      ) : (
        <SplitChainRisk ticket={ticket} onOpenParent={onOpenTicket} />
      )}
    </>
  );
}

function Details({
  ticket,
  run,
  project,
  projects,
  editing,
  onDoneEditing,
  onOpenTicket,
}: {
  ticket: Ticket;
  run: Run | null;
  project: Project | null;
  projects: Project[];
  editing: boolean;
  onDoneEditing: () => void;
  onOpenTicket: (ticketId: string) => void;
}) {
  const active = ticket.status === 'in_progress' || isQueued(ticket);

  return (
    <>
      <RiskSection ticket={ticket} run={run} onOpenTicket={onOpenTicket} />
      {testGateVisible(ticket) && ticket.testGateHold ? (
        <TestGatePanel hold={ticket.testGateHold} />
      ) : null}
      {ticket.review ? (
        <ReviewPanel
          review={ticket.review}
          ticketId={ticket.id}
          activeRun={active}
        />
      ) : null}
      {editing ? (
        <Editor
          ticket={ticket}
          repo={project?.repoFullName ?? ''}
          projects={projects}
          onDone={onDoneEditing}
        />
      ) : ticket.description ? (
        <Markdown>{ticket.description}</Markdown>
      ) : (
        <Text fontSize="sm" color="fg.subtle">
          Ei kuvausta.
        </Text>
      )}
      {editing ? null : <ReferenceBadges ticket={ticket} />}
      <AttachmentsSection ticket={ticket} locked={active} />
      {editing ? null : (
        <SplitTicketLinks ticket={ticket} onOpen={onOpenTicket} />
      )}
      <Blockers ticket={ticket} locked={active} onOpenTicket={onOpenTicket} />
      <Separator my={6} />
      <Text fontSize="xs" color="fg.muted">
        {project?.repoFullName}
        {ticket.branch ? ` · ${ticket.branch}` : ''}
      </Text>
    </>
  );
}

export function TicketTabs({
  ticket,
  run,
  project,
  projects,
  tab,
  onTab,
  editing,
  onDoneEditing,
  onOpenTicket,
}: {
  ticket: Ticket;
  run: Run | null;
  project: Project | null;
  projects: Project[];
  tab: string;
  onTab: (tab: string) => void;
  editing: boolean;
  onDoneEditing: () => void;
  onOpenTicket: (ticketId: string) => void;
}) {
  const comments = useComments(ticket.id);
  const runs = useRuns(ticket.id);
  return (
    <Tabs.Root
      value={tab}
      onValueChange={e => onTab(e.value)}
      size="sm"
      variant="line"
    >
      <Tabs.List>
        <Tabs.Trigger value="details">
          Kuvaus
          {ticket.status === 'needs_approval' ? (
            <Badge size="xs" colorPalette="orange" ms={1}>
              Lupa
            </Badge>
          ) : null}
        </Tabs.Trigger>
        <Tabs.Trigger value="comments">
          Keskustelu
          <CountBadge count={comments?.length} />
          {ticket.status === 'needs_input' ? (
            <Badge size="xs" colorPalette="orange" ms={1}>
              Vastaa
            </Badge>
          ) : null}
        </Tabs.Trigger>
        <Tabs.Trigger value="runs">
          Agenttiajot
          <CountBadge count={runs?.length} />
        </Tabs.Trigger>
      </Tabs.List>
      <Tabs.Content value="details">
        <Details
          ticket={ticket}
          run={run}
          project={project}
          projects={projects}
          editing={editing}
          onDoneEditing={onDoneEditing}
          onOpenTicket={onOpenTicket}
        />
      </Tabs.Content>
      <Tabs.Content value="comments">
        <Comments ticket={ticket} />
      </Tabs.Content>
      <Tabs.Content value="runs">
        <RunHistory ticketId={ticket.id} />
      </Tabs.Content>
    </Tabs.Root>
  );
}
