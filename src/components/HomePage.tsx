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
  LuEllipsisVertical,
  LuGithub,
  LuLogOut,
  LuPlus,
  LuSettings,
} from 'react-icons/lu';
import type { Project, Ticket } from '@shared/types';
import { useAuth } from '@/context/AuthContext';
import { useProjects, useTickets } from '@/lib/firestore';
import { Board } from '@/components/Board';
import { TicketDrawer } from '@/components/TicketDrawer';
import { NewTicketDialog } from '@/components/NewTicketDialog';
import { ConnectRepoDialog } from '@/components/ConnectRepoDialog';
import { ProjectSwitcher } from '@/components/ProjectSwitcher';
import { ProjectSettingsDialog } from '@/components/ProjectSettingsDialog';
import { ColorModeButton } from '@/components/ui/color-mode';
import { FilterControls, FilterRow } from '@/components/BoardFilter';
import { filterTickets, NO_FILTER } from '@/lib/board';

const PROJECT_KEY = 'kancode-project';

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
  onSignOut,
}: {
  onConnect: () => void;
  /** Null when no project is selected. */
  onSettings: (() => void) | null;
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
  const { project, selectProject } = useSelectedProject(projects);
  const { openTicketId, openTicketById } = useTicketInUrl(selectProject);
  const [newStatus, setNewStatus] = useState<'backlog' | 'todo' | null>(null);
  // Each opening gets a new key, so the dialog's form starts fresh.
  const [connect, setConnect] = useState({ open: false, key: 0 });
  const [settings, setSettings] = useState({ open: false, key: 0 });
  const openConnect = () => setConnect(c => ({ open: true, key: c.key + 1 }));
  const openSettings = () => setSettings(s => ({ open: true, key: s.key + 1 }));

  const tickets = useTickets(project?.id ?? null);
  const [filter, setFilter] = useState(NO_FILTER);
  const [searchOpen, setSearchOpen] = useState(false);
  const shown = useMemo(
    () => filterTickets(tickets ?? [], filter),
    [tickets, filter]
  );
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
              onSelect={selectProject}
              onConnect={openConnect}
              onSettings={openSettings}
            />
          ) : null}
        </HStack>
        <HStack gap={1}>
          {project ? (
            <FilterControls
              filter={filter}
              onChange={setFilter}
              onToggleSearch={() => setSearchOpen(open => !open)}
            />
          ) : null}
          {project ? (
            <Button
              size="sm"
              colorPalette="purple"
              onClick={() => setNewStatus('backlog')}
            >
              <LuPlus />{' '}
              <Box display={{ base: 'none', sm: 'inline' }}>Tiketti</Box>
            </Button>
          ) : null}
          <ColorModeButton />
          <AppMenu
            onConnect={openConnect}
            onSettings={project ? openSettings : null}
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

      <Box
        as="main"
        id="sisalto"
        flex="1"
        minH={0}
        pb="env(safe-area-inset-bottom)"
      >
        <MainContent
          loading={projects === null || (project !== null && tickets === null)}
          hasProjects={(projects?.length ?? 0) > 0}
          tickets={shown}
          onConnect={openConnect}
          onOpen={openTicketById}
          onAdd={setNewStatus}
        />
      </Box>

      <TicketDrawer
        ticket={openTicket}
        project={project}
        projects={projects ?? []}
        onClose={() => openTicketById(null)}
      />
      {project ? (
        <NewTicketDialog
          project={project}
          status={newStatus}
          onClose={() => setNewStatus(null)}
        />
      ) : null}
      <ConnectRepoDialog
        key={`connect:${connect.key}`}
        open={connect.open}
        connected={projects?.map(p => p.repoFullName) ?? []}
        onClose={() => setConnect(c => ({ ...c, open: false }))}
        onConnected={selectProject}
      />
      <ProjectSettingsDialog
        key={`settings:${settings.key}:${project?.id}`}
        project={project}
        open={settings.open}
        onClose={() => setSettings(s => ({ ...s, open: false }))}
      />
    </Flex>
  );
}
