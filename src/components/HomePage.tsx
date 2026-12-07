'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';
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
  LuKeyRound,
  LuListOrdered,
  LuEllipsisVertical,
  LuGithub,
  LuLogOut,
  LuPlus,
  LuSettings,
} from 'react-icons/lu';
import type { Project, Ticket } from '@shared/types';
import { useAuth } from '@/context/AuthContext';
import {
  useAppSettings,
  useBacklogTickets,
  useProjects,
  useTickets,
} from '@/lib/firestore';
import { Board } from '@/components/Board';
import { TicketDrawer } from '@/components/TicketDrawer';
import { NewTicketDialog } from '@/components/NewTicketDialog';
import { ConnectRepoDialog } from '@/components/ConnectRepoDialog';
import { ProjectSwitcher } from '@/components/ProjectSwitcher';
import { ProjectSettingsDialog } from '@/components/ProjectSettingsDialog';
import { ColorModeButton } from '@/components/ui/color-mode';
import { FilterControls, FilterRow } from '@/components/BoardFilter';
import { StatsDialog } from '@/components/StatsDialog';
import { QueueDialog } from '@/components/QueueDialog';
import { ApiTokensDialog } from '@/components/ApiTokensDialog';
import { NotificationsMenuItem } from '@/components/NotificationsMenuItem';
import {
  countBacklog,
  filterTickets,
  NO_FILTER,
  type TicketFilter,
} from '@/lib/board';

const PROJECT_KEY = 'kancode-project';
const NO_PROJECTS: Project[] = [];

/** The chosen project (remembered in localStorage), or the first one. */
function useSelectedProject(projects: Project[] | null) {
  const [chosenId, setChosenId] = useState<string | null>(() =>
    typeof window === 'undefined' ? null : localStorage.getItem(PROJECT_KEY)
  );
  const project =
    projects?.find(p => p.id === chosenId) ?? projects?.[0] ?? null;
  const selectProject = useCallback((id: string) => {
    setChosenId(id);
    localStorage.setItem(PROJECT_KEY, id);
  }, []);
  return { project, selectProject };
}

/**
 * The open ticket lives in the URL (?ticket=…), so PR links and shared
 * links open it directly, switching to its project.
 */
function useTicketInUrl(selectProject: (id: string) => void) {
  const [openTicketId, setOpenTicketId] = useState<string | null>(null);

  const openTicketById = useCallback((id: string | null) => {
    setOpenTicketId(id);
    const url = new URL(window.location.href);
    if (id) url.searchParams.set('ticket', id);
    else url.searchParams.delete('ticket');
    window.history.replaceState(null, '', url);
  }, []);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('ticket');
    if (!id) return;
    void getDoc(doc(db, 'tickets', id)).then(snap => {
      if (!snap.exists()) return;
      selectProject(snap.get('projectId') as string);
      setOpenTicketId(id);
    });
  }, [selectProject]);

  return { openTicketId, openTicketById };
}

/**
 * A dialog's open state. Each opening gets a new key, so a dialog keyed
 * with it starts from fresh state.
 */
function useDialog() {
  const [state, setState] = useState({ open: false, key: 0 });
  const show = useCallback(
    () => setState(s => ({ open: true, key: s.key + 1 })),
    []
  );
  const hide = useCallback(() => setState(s => ({ ...s, open: false })), []);
  return { ...state, show, hide };
}

type NewTicketTarget = 'backlog' | 'todo';

/**
 * The new ticket dialog: the column it was opened from, and a key that
 * changes on every open so a draft closed without saving starts over.
 */
function useNewTicket() {
  const [state, setState] = useState<{
    status: NewTicketTarget | null;
    key: number;
  }>({ status: null, key: 0 });
  const show = useCallback(
    (status: NewTicketTarget) => setState(s => ({ status, key: s.key + 1 })),
    []
  );
  const hide = useCallback(() => setState(s => ({ ...s, status: null })), []);
  return { ...state, show, hide };
}

/** The board's search and priority filter, and the tickets they leave. */
function useBoardFilter(tickets: Ticket[] | null) {
  const [filter, setFilter] = useState(NO_FILTER);
  const [searchOpen, setSearchOpen] = useState(false);
  const shown = useMemo(
    () => filterTickets(tickets ?? [], filter),
    [tickets, filter]
  );
  const toggleSearch = useCallback(() => setSearchOpen(open => !open), []);
  return { filter, setFilter, searchOpen, toggleSearch, shown };
}

/** Logo, name and the project switcher. */
function Brand({
  projects,
  project,
  onSelect,
  onConnect,
  onSettings,
}: {
  projects: Project[] | null;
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
      {projects && projects.length > 0 ? (
        <ProjectSwitcher
          projects={projects}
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

/** Header controls for the selected project: search, filter, new ticket. */
function ProjectControls({
  filter,
  onFilter,
  onToggleSearch,
  onNewTicket,
}: {
  filter: TicketFilter;
  onFilter: (filter: TicketFilter) => void;
  onToggleSearch: () => void;
  onNewTicket: () => void;
}) {
  return (
    <>
      <FilterControls
        filter={filter}
        onChange={onFilter}
        onToggleSearch={onToggleSearch}
      />
      <Button size="sm" colorPalette="purple" onClick={onNewTicket}>
        <LuPlus /> <Box display={{ base: 'none', sm: 'inline' }}>Tiketti</Box>
      </Button>
    </>
  );
}

function MainContent({
  loading,
  hasProjects,
  tickets,
  onConnect,
  onOpen,
  onAdd,
}: {
  loading: boolean;
  hasProjects: boolean;
  tickets: Ticket[];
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
  return <Board tickets={tickets} onOpen={onOpen} onAdd={onAdd} />;
}

function AppMenu({
  onConnect,
  onSettings,
  onQueue,
  onStats,
  onTokens,
  onSignOut,
}: {
  onConnect: () => void;
  /** Null when no project is selected. */
  onSettings: (() => void) | null;
  onQueue: () => void;
  onStats: () => void;
  onTokens: () => void;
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
            <Menu.Item value="connect" onClick={onConnect}>
              <LuGithub /> Kytke repo
            </Menu.Item>
            {onSettings ? (
              <Menu.Item value="settings" onClick={onSettings}>
                <LuSettings /> Projektin asetukset
              </Menu.Item>
            ) : null}
            <Menu.Item value="queue" onClick={onQueue}>
              <LuListOrdered /> Jono
            </Menu.Item>
            <Menu.Item value="stats" onClick={onStats}>
              <LuChartColumn /> Tilastot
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

function BudgetBanner() {
  return (
    <Box
      mx={{ base: 3, md: 6 }}
      mb={2}
      px={3}
      py={2}
      borderRadius="md"
      bg="orange.subtle"
      color="orange.fg"
      fontSize="sm"
    >
      Kuukausibudjetti täynnä – uudet ajot odottavat jonossa. Nosta budjettia
      Tilastot-näkymässä.
    </Box>
  );
}

function NoProjects({ onConnect }: { onConnect: () => void }) {
  return (
    <Center h="full" px={6}>
      <Stack align="center" gap={4} textAlign="center" maxW="sm">
        <Heading size="lg">Kytke ensimmäinen repo</Heading>
        <Text color="fg.muted">
          Kancode toteuttaa tikettisi Claude-agenteilla suoraan GitHub-repoosi:
          koodi, testit, PR ja merge.
        </Text>
        <Button colorPalette="purple" onClick={onConnect}>
          <LuGithub /> Kytke GitHub-repo
        </Button>
      </Stack>
    </Center>
  );
}

export default function HomePage() {
  const { signOut } = useAuth();
  const projects = useProjects();
  const projectList = projects ?? NO_PROJECTS;
  const { project, selectProject } = useSelectedProject(projects);
  const { openTicketId, openTicketById } = useTicketInUrl(selectProject);
  const newTicket = useNewTicket();
  const connect = useDialog();
  const settings = useDialog();
  const stats = useDialog();
  const queue = useDialog();
  const tokens = useDialog();
  const appSettings = useAppSettings();

  const tickets = useTickets(project?.id ?? null);
  const { filter, setFilter, searchOpen, toggleSearch, shown } =
    useBoardFilter(tickets);
  const openTicket = useMemo(
    () => tickets?.find(t => t.id === openTicketId) ?? null,
    [tickets, openTicketId]
  );

  return (
    <Flex direction="column" h="100dvh" pt="env(safe-area-inset-top)">
      <HStack
        as="header"
        px={{ base: 3, md: 6 }}
        py={3}
        gap={3}
        justify="space-between"
      >
        <Brand
          projects={projects}
          project={project}
          onSelect={selectProject}
          onConnect={connect.show}
          onSettings={settings.show}
        />
        <HStack gap={1}>
          {project ? (
            <ProjectControls
              filter={filter}
              onFilter={setFilter}
              onToggleSearch={toggleSearch}
              onNewTicket={() => newTicket.show('backlog')}
            />
          ) : null}
          <ColorModeButton />
          <AppMenu
            onConnect={connect.show}
            onSettings={project ? settings.show : null}
            onQueue={queue.show}
            onStats={stats.show}
            onTokens={tokens.show}
            onSignOut={() => void signOut()}
          />
        </HStack>
      </HStack>
      {project ? (
        <FilterRow
          filter={filter}
          onChange={setFilter}
          searchOpen={searchOpen}
        />
      ) : null}
      {appSettings.budgetReached ? <BudgetBanner /> : null}

      <Box
        as="main"
        id="sisalto"
        flex="1"
        minH={0}
        pb="env(safe-area-inset-bottom)"
      >
        <MainContent
          loading={projects === null || (project !== null && tickets === null)}
          hasProjects={projectList.length > 0}
          tickets={shown}
          onConnect={connect.show}
          onOpen={openTicketById}
          onAdd={newTicket.show}
        />
      </Box>

      <TicketDrawer
        ticket={openTicket}
        project={project}
        projects={projectList}
        onClose={() => openTicketById(null)}
      />
      {project ? (
        <NewTicketDialog
          key={`new:${newTicket.key}:${project.id}`}
          project={project}
          projects={projectList}
          status={newTicket.status}
          onClose={newTicket.hide}
        />
      ) : null}
      <ConnectRepoDialog
        key={`connect:${connect.key}`}
        open={connect.open}
        connected={projectList.map(p => p.repoFullName)}
        onClose={connect.hide}
        onConnected={selectProject}
      />
      {stats.key > 0 ? (
        <StatsDialog
          key={`stats:${stats.key}`}
          open={stats.open}
          onClose={stats.hide}
          projects={projectList}
          settings={appSettings}
        />
      ) : null}
      {queue.open ? (
        <QueueDialog
          key={`queue:${queue.key}`}
          open={queue.open}
          onClose={queue.hide}
          projects={projectList}
          budgetReached={Boolean(appSettings.budgetReached)}
          onOpenTicket={(projectId, ticketId) => {
            selectProject(projectId);
            openTicketById(ticketId);
          }}
        />
      ) : null}
      {tokens.open ? (
        <ApiTokensDialog
          key={`tokens:${tokens.key}`}
          open={tokens.open}
          onClose={tokens.hide}
        />
      ) : null}
      <ProjectSettingsDialog
        key={`settings:${settings.key}:${project?.id}`}
        project={project}
        open={settings.open}
        onClose={settings.hide}
      />
    </Flex>
  );
}
