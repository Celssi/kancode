'use client';

import { useMemo } from 'react';
import {
  Box,
  Button,
  Center,
  Flex,
  Heading,
  HStack,
  IconButton,
  Image,
  Menu,
  Portal,
  Spinner,
  Stack,
  Text,
} from '@chakra-ui/react';
import {
  LuChartColumn,
  LuCircleHelp,
  LuCpu,
  LuKeyRound,
  LuListOrdered,
  LuEllipsisVertical,
  LuGithub,
  LuLogOut,
  LuSettings,
} from 'react-icons/lu';
import type { AppSettings, Project, Ticket } from '@shared/types';
import type { ActiveRunSlice } from '@shared/runDisplay';
import { useBacklogTickets } from '@/lib/firestore';
import { Board } from '@/components/Board';
import { BoardAll } from '@/components/BoardAll';
import { Dashboard } from '@/components/Dashboard';
import type { HomeView } from '@/components/ViewToggle';
import { ProjectSwitcher } from '@/components/ProjectSwitcher';
import { NotificationsMenuItem } from '@/components/NotificationsMenuItem';
import { RunnerTargetMenuItems } from '@/components/RunnerTargetToggle';
import { countBacklog, type TicketFilter } from '@/lib/board';

/** Logo, name and the project switcher. */
export function Brand({
  projectsForSwitcher,
  project,
  onSelect,
  onConnect,
  onSettings,
}: {
  projectsForSwitcher: Project[] | null;
  project: Project | null;
  onSelect: (id: string) => void;
  onConnect: () => void;
  onSettings: () => void;
}) {
  const backlog = useBacklogTickets();
  const backlogCounts = useMemo(
    () => (backlog ? countBacklog(backlog) : null),
    [backlog]
  );
  return (
    <HStack gap={2} minW={0}>
      <Image
        src="/icons/icon-96x96.png"
        alt=""
        boxSize="28px"
        borderRadius="md"
      />
      <Heading size="md" display={{ base: 'none', lg: 'block' }} me={2}>
        Kancode
      </Heading>
      {projectsForSwitcher && projectsForSwitcher.length > 0 && project ? (
        <ProjectSwitcher
          projects={projectsForSwitcher}
          current={project}
          backlogCounts={backlogCounts}
          onSelect={onSelect}
          onConnect={onConnect}
          onSettings={onSettings}
        />
      ) : null}
    </HStack>
  );
}

function MainContent({
  view,
  loading,
  hasProjects,
  tickets,
  filter,
  activeRunByTicketId,
  onConnect,
  onOpen,
  onAdd,
}: {
  view: HomeView;
  loading: boolean;
  hasProjects: boolean;
  tickets: Ticket[];
  filter: TicketFilter;
  activeRunByTicketId: Map<string, ActiveRunSlice>;
  onConnect: () => void;
  onOpen: (id: string) => void;
  onAdd: (status: 'backlog' | 'todo') => void;
}) {
  if (loading) {
    return (
      <Center h="full">
        <Spinner />
      </Center>
    );
  }
  if (!hasProjects) return <NoProjects onConnect={onConnect} />;

  if (view === 'board-all') {
    return (
      <BoardAll
        filter={filter}
        activeRunByTicketId={activeRunByTicketId}
        onOpen={onOpen}
        onAdd={onAdd}
      />
    );
  }

  return (
    <Board
      tickets={tickets}
      activeRunByTicketId={activeRunByTicketId}
      onOpen={onOpen}
      onAdd={onAdd}
    />
  );
}

export function AppMenu({
  appSettings,
  onConnect,
  onSettings,
  onQueue,
  onStats,
  onHelp,
  onTokens,
  onModels,
  onSignOut,
}: {
  appSettings: AppSettings;
  onConnect: () => void;
  /** Null when no project is selected. */
  onSettings: (() => void) | null;
  onQueue: () => void;
  onStats: () => void;
  onHelp: () => void;
  onTokens: () => void;
  onModels: () => void;
  onSignOut: () => void;
}) {
  return (
    <Menu.Root>
      <Menu.Trigger asChild>
        <IconButton aria-label="Valikko" variant="ghost" size="sm">
          <LuEllipsisVertical />
        </IconButton>
      </Menu.Trigger>
      <Portal>
        <Menu.Positioner>
          <Menu.Content>
            {/* The header shows the runner toggle on wider screens. */}
            <Box hideFrom="md">
              <RunnerTargetMenuItems settings={appSettings} />
            </Box>
            <Menu.Item value="connect" onClick={onConnect}>
              <LuGithub /> Kytke repo
            </Menu.Item>
            {onSettings ? (
              <Menu.Item value="settings" onClick={onSettings}>
                <LuSettings /> Projektin asetukset
              </Menu.Item>
            ) : null}
            <Menu.Item value="models" onClick={onModels}>
              <LuCpu /> Mallit
            </Menu.Item>
            <Menu.Item value="queue" onClick={onQueue}>
              <LuListOrdered /> Jono
            </Menu.Item>
            <Menu.Item value="stats" onClick={onStats}>
              <LuChartColumn /> Tilastot
            </Menu.Item>
            <Menu.Item value="help" onClick={onHelp}>
              <LuCircleHelp /> Ohje
            </Menu.Item>
            <NotificationsMenuItem />
            <Menu.Item value="tokens" onClick={onTokens}>
              <LuKeyRound /> API-avaimet (MCP)
            </Menu.Item>
            <Menu.Separator />
            <Menu.Item value="logout" onClick={onSignOut}>
              <LuLogOut /> Kirjaudu ulos
            </Menu.Item>
          </Menu.Content>
        </Menu.Positioner>
      </Portal>
    </Menu.Root>
  );
}

export function BudgetBanner({ onStats }: { onStats: () => void }) {
  return (
    <Flex
      mx={{ base: 3, md: 6 }}
      mb={2}
      px={3}
      py={2}
      borderRadius="md"
      bg="orange.subtle"
      color="orange.fg"
      fontSize="sm"
      align="center"
      justify="space-between"
      gap={3}
      wrap="wrap"
    >
      <Text>
        Kuukausibudjetti on täynnä. Uudet ajot odottavat jonossa, kunnes nostat
        budjettia.
      </Text>
      <Button
        size="xs"
        variant="outline"
        colorPalette="orange"
        onClick={onStats}
      >
        Avaa tilastot
      </Button>
    </Flex>
  );
}

function NoProjects({ onConnect }: { onConnect: () => void }) {
  return (
    <Center h="full" px={6}>
      <Stack align="center" gap={4} textAlign="center" maxW="sm">
        <Heading size="lg">Kytke ensimmäinen repo</Heading>
        <Text color="fg.muted">
          Kancode toteuttaa tikettisi Gemini-agenteilla suoraan GitHub-repoosi:
          koodi, testit, PR ja merge.
        </Text>
        <Button colorPalette="purple" onClick={onConnect}>
          <LuGithub /> Kytke GitHub-repo
        </Button>
      </Stack>
    </Center>
  );
}

export function HomePageMain({
  view,
  projects,
  projectList,
  appSettings,
  filter,
  board,
  onConnect,
  onOpenTicket,
}: {
  view: HomeView;
  projects: Project[] | null;
  projectList: Project[];
  appSettings: AppSettings;
  filter: TicketFilter;
  board: {
    loading: boolean;
    tickets: Ticket[];
    onOpen: (id: string) => void;
    onAdd: (status: 'backlog' | 'todo') => void;
    activeRunByTicketId: Map<string, ActiveRunSlice>;
  };
  onConnect: () => void;
  onOpenTicket: (projectId: string, ticketId: string) => void;
}) {
  if (view === 'dashboard') {
    if (projectList.length === 0 && projects !== null) {
      return <NoProjects onConnect={onConnect} />;
    }
    return (
      <Dashboard
        projects={projectList}
        appSettings={appSettings}
        onOpenTicket={onOpenTicket}
      />
    );
  }
  return (
    <MainContent
      view={view}
      loading={board.loading}
      hasProjects={projectList.length > 0}
      tickets={board.tickets}
      filter={filter}
      activeRunByTicketId={board.activeRunByTicketId}
      onConnect={onConnect}
      onOpen={board.onOpen}
      onAdd={board.onAdd}
    />
  );
}
