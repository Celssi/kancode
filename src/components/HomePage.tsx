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
  NativeSelect,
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
import { useAuth } from '@/context/AuthContext';
import { useProjects, useTickets } from '@/lib/firestore';
import { Board } from '@/components/Board';
import { TicketDrawer } from '@/components/TicketDrawer';
import { NewTicketDialog } from '@/components/NewTicketDialog';
import { ConnectRepoDialog } from '@/components/ConnectRepoDialog';
import { ProjectSettingsDialog } from '@/components/ProjectSettingsDialog';
import { ColorModeButton } from '@/components/ui/color-mode';

const PROJECT_KEY = 'kancode-project';

export default function HomePage() {
  const { signOut } = useAuth();
  const projects = useProjects();
  const [projectId, setProjectId] = useState<string | null>(null);
  const [openTicketId, setOpenTicketId] = useState<string | null>(null);
  const [newStatus, setNewStatus] = useState<'backlog' | 'todo' | null>(null);
  const [connectOpen, setConnectOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    if (!projects || projects.length === 0) return;
    if (projectId && projects.some(p => p.id === projectId)) return;
    const saved = localStorage.getItem(PROJECT_KEY);
    setProjectId(projects.find(p => p.id === saved)?.id ?? projects[0].id);
  }, [projects, projectId]);

  const selectProject = useCallback((id: string) => {
    setProjectId(id);
    localStorage.setItem(PROJECT_KEY, id);
  }, []);

  // The open ticket lives in the URL (?ticket=…), so PR links and shared
  // links open it directly.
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

  const project = projects?.find(p => p.id === projectId) ?? null;
  const tickets = useTickets(project?.id ?? null);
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
          <Heading size="md" display={{ base: 'none', sm: 'block' }}>
            Kancode
          </Heading>
          {projects && projects.length > 0 ? (
            <NativeSelect.Root size="sm" width={{ base: '44', md: '64' }}>
              <NativeSelect.Field
                value={projectId ?? ''}
                onChange={e => selectProject(e.target.value)}
                aria-label="Projekti"
              >
                {projects.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </NativeSelect.Field>
              <NativeSelect.Indicator />
            </NativeSelect.Root>
          ) : null}
        </HStack>
        <HStack gap={1}>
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
          <Menu.Root>
            <Menu.Trigger asChild>
              <IconButton aria-label="Valikko" variant="ghost" size="sm">
                <LuEllipsisVertical />
              </IconButton>
            </Menu.Trigger>
            <Portal>
              <Menu.Positioner>
                <Menu.Content>
                  <Menu.Item
                    value="connect"
                    onClick={() => setConnectOpen(true)}
                  >
                    <LuGithub /> Kytke repo
                  </Menu.Item>
                  {project ? (
                    <Menu.Item
                      value="settings"
                      onClick={() => setSettingsOpen(true)}
                    >
                      <LuSettings /> Projektin asetukset
                    </Menu.Item>
                  ) : null}
                  <Menu.Separator />
                  <Menu.Item value="logout" onClick={() => void signOut()}>
                    <LuLogOut /> Kirjaudu ulos
                  </Menu.Item>
                </Menu.Content>
              </Menu.Positioner>
            </Portal>
          </Menu.Root>
        </HStack>
      </HStack>

      <Box
        as="main"
        id="sisalto"
        flex="1"
        minH={0}
        pb="env(safe-area-inset-bottom)"
      >
        {projects === null || (project && tickets === null) ? (
          <Center h="full">
            <Spinner />
          </Center>
        ) : projects.length === 0 ? (
          <Center h="full" px={6}>
            <Stack align="center" gap={4} textAlign="center" maxW="sm">
              <Heading size="lg">Kytke ensimmäinen repo</Heading>
              <Text color="fg.muted">
                Kancode toteuttaa tikettisi Claude-agenteilla suoraan
                GitHub-repoosi: koodi, testit, PR ja merge.
              </Text>
              <Button
                colorPalette="purple"
                onClick={() => setConnectOpen(true)}
              >
                <LuGithub /> Kytke GitHub-repo
              </Button>
            </Stack>
          </Center>
        ) : (
          <Board
            tickets={tickets ?? []}
            onOpen={openTicketById}
            onAdd={setNewStatus}
          />
        )}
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
        open={connectOpen}
        connected={projects?.map(p => p.repoFullName) ?? []}
        onClose={() => setConnectOpen(false)}
        onConnected={selectProject}
      />
      <ProjectSettingsDialog
        project={project}
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
      />
    </Flex>
  );
}
