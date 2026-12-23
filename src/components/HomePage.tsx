'use client';

import { useCallback, useMemo } from 'react';
import { Box, Flex } from '@chakra-ui/react';
import type { Project } from '@shared/types';
import type { ActiveRunSlice } from '@shared/runDisplay';
import { useAuth } from '@/context/AuthContext';
import {
  useAppSettings,
  useProjects,
  useActiveRuns,
  useTickets,
} from '@/lib/firestore';
import {
  useBoardFilter,
  useDialog,
  useHomeView,
  useNewTicket,
  useSelectedProject,
  useTicketInUrl,
} from '@/lib/useHomePage';
import { HomePageDialogs } from '@/components/HomePageDialogs';
import { HomePageHeader } from '@/components/HomePageHeader';
import {
  AppMenu,
  Brand,
  BudgetBanner,
  HomePageMain,
} from '@/components/HomePageParts';

const NO_PROJECTS: Project[] = [];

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
  const help = useDialog();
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
            onHelp={help.show}
            onTokens={tokens.show}
            onModels={models.show}
            onSignOut={() => void signOut()}
          />
        }
      />
      {appSettings.budgetReached ? <BudgetBanner onStats={stats.show} /> : null}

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
        help={help}
        selectProject={selectProject}
        openTicketById={openTicketById}
      />
    </Flex>
  );
}
