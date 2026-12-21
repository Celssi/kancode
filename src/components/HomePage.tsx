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
import { useAuth } from '@/context/AuthContext';
import {
  useAppSettings,
  useBacklogTickets,
  useProjects,
  useActiveRuns,
  useTickets,
} from '@/lib/firestore';
import { Board } from '@/components/Board';
import { BoardAll } from '@/components/BoardAll';
import { Dashboard } from '@/components/Dashboard';
import type { HomeView } from '@/components/ViewToggle';
import { ProjectSwitcher } from '@/components/ProjectSwitcher';
import { HomePageDialogs } from '@/components/HomePageDialogs';
import { HomePageHeader } from '@/components/HomePageHeader';
import { NotificationsMenuItem } from '@/components/NotificationsMenuItem';
import { RunnerTargetMenuItems } from '@/components/RunnerTargetToggle';
import { countBacklog, filterTickets, NO_FILTER } from '@/lib/board';

const PROJECT_KEY = 'kancode-project';
const VIEW_KEY = 'kancode-view';
const NO_PROJECTS: Project[] = [];

function useHomeView() {
  const [view, setView] = useState<HomeView>(() => {
    if (typeof window === 'undefined') return 'dashboard';
    const stored = localStorage.getItem(VIEW_KEY);
    if (stored === 'board' || stored === 'board-all') return stored;
    return 'dashboard';
  });
  const selectView = useCallback((next: HomeView) => {
    setView(next);
    localStorage.setItem(VIEW_KEY, next);
  }, []);
  return { view, selectView };
}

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
  filter: import('@/lib/board').TicketFilter;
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

function AppMenu({
  appSettings,
  onConnect,
  onSettings,
  onQueue,
  onStats,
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

function HomePageMain({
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
  filter: import('@/lib/board').TicketFilter;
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
  const models = useDialog();
  const appSettings = useAppSettings();
  const { view, selectView } = useHomeView();

  const tickets = useTickets(project?.id ?? null);
  const activeRuns = useActiveRuns();
  const activeRunByTicketId = useMemo(() => {
    const map = new Map<string, ActiveRunSlice>();
    for (const run of activeRuns ?? []) {
      map.set(run.ticketId, run);
    }
    return map;
  }, [activeRuns]);
  const { filter, setFilter, searchOpen, toggleSearch, shown } =
    useBoardFilter(tickets);
  const openTicket = useMemo(
    () => tickets?.find(t => t.id === openTicketId) ?? null,
    [tickets, openTicketId]
  );

  const openTicketFromProject = useCallback(
    (projectId: string, ticketId: string) => {
      selectProject(projectId);
      openTicketById(ticketId);
    },
    [openTicketById, selectProject]
  );

  return (
    <Flex direction="column" h="100dvh" pt="env(safe-area-inset-top)">
      <HomePageHeader
        view={view}
        onViewChange={selectView}
        project={view === 'board' ? project : null}
        filter={filter}
        onFilter={setFilter}
        searchOpen={searchOpen}
        onToggleSearch={toggleSearch}
        onNewTicket={() => newTicket.show('backlog')}
        appSettings={appSettings}
        brand={
          <Brand
            project={view === 'board' ? project : null}
            projectsForSwitcher={projects}
            onSelect={selectProject}
            onConnect={connect.show}
            onSettings={settings.show}
          />
        }
        appMenu={
          <AppMenu
            appSettings={appSettings}
            onConnect={connect.show}
            onSettings={view === 'board' && project ? settings.show : null}
            onQueue={queue.show}
            onStats={stats.show}
            onTokens={tokens.show}
            onModels={models.show}
            onSignOut={() => void signOut()}
          />
        }
      />
      {appSettings.budgetReached ? <BudgetBanner /> : null}

      <Box
        as="main"
        id="sisalto"
        flex="1"
        minH={0}
        pb="env(safe-area-inset-bottom)"
      >
        <HomePageMain
          view={view}
          projects={projects}
          projectList={projectList}
          appSettings={appSettings}
          filter={filter}
          onConnect={connect.show}
          onOpenTicket={openTicketFromProject}
          board={{
            loading:
              projects === null || (project !== null && tickets === null),
            tickets: shown,
            onOpen: openTicketById,
            onAdd: newTicket.show,
            activeRunByTicketId,
          }}
        />
      </Box>

      <HomePageDialogs
        project={project}
        projectList={projectList}
        openTicket={openTicket}
        appSettings={appSettings}
        newTicket={newTicket}
        connect={connect}
        settings={settings}
        stats={stats}
        queue={queue}
        tokens={tokens}
        models={models}
        selectProject={selectProject}
        openTicketById={openTicketById}
      />
    </Flex>
  );
}
