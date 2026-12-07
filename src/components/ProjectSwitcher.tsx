'use client';

import { useMemo, useState } from 'react';
import {
  Box,
  Button,
  HStack,
  Input,
  InputGroup,
  Popover,
  Portal,
  Separator,
  Stack,
  Text,
} from '@chakra-ui/react';
import {
  LuCheck,
  LuChevronsUpDown,
  LuGithub,
  LuPlus,
  LuSearch,
  LuSettings,
} from 'react-icons/lu';
import type { Project } from '@shared/types';
import { repoLabel } from '@/lib/board';

function Row({
  children,
  onClick,
  selected,
}: {
  children: React.ReactNode;
  onClick: () => void;
  selected?: boolean;
}) {
  return (
    <Box
      as="button"
      w="full"
      textAlign="left"
      px={2.5}
      py={2}
      borderRadius="md"
      bg={selected ? 'bg.muted' : undefined}
      _hover={{ bg: 'bg.muted' }}
      _focusVisible={{ outline: '2px solid', outlineColor: 'purple.solid' }}
      onClick={onClick}
    >
      {children}
    </Box>
  );
}

export function ProjectSwitcher({
  projects,
  current,
  backlogCounts,
  onSelect,
  onConnect,
  onSettings,
}: {
  projects: Project[];
  current: Project | null;
  /** Backlog tickets per project id; null while loading. */
  backlogCounts: Map<string, number> | null;
  onSelect: (id: string) => void;
  onConnect: () => void;
  onSettings: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('');
  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q
      ? projects.filter(
          p =>
            p.name.toLowerCase().includes(q) ||
            p.repoFullName.toLowerCase().includes(q)
        )
      : projects;
  }, [projects, filter]);

  const choose = (action: () => void) => {
    setOpen(false);
    setFilter('');
    action();
  };

  return (
    <Popover.Root
      open={open}
      onOpenChange={e => {
        setOpen(e.open);
        if (!e.open) setFilter('');
      }}
      positioning={{ placement: 'bottom-start' }}
      initialFocusEl={() => document.getElementById('project-filter')}
    >
      <Popover.Trigger asChild>
        <Button
          variant="ghost"
          size="sm"
          px={2}
          h="auto"
          py={1}
          maxW={{ base: '58vw', md: '360px' }}
          justifyContent="flex-start"
          aria-label="Vaihda projektia"
        >
          <LuGithub />
          <Stack gap={0} align="flex-start" minW={0} textAlign="left">
            <Text
              fontWeight="semibold"
              fontSize="sm"
              truncate
              maxW="full"
              lineHeight="1.25"
            >
              {current?.name ?? 'Valitse projekti'}
            </Text>
            {current ? (
              <Text
                fontSize="2xs"
                color="fg.muted"
                truncate
                maxW="full"
                lineHeight="1.25"
                display={{ base: 'none', sm: 'block' }}
              >
                {repoLabel(current.repoFullName, current.id, backlogCounts)}
              </Text>
            ) : null}
          </Stack>
          <Box color="fg.muted" flexShrink={0}>
            <LuChevronsUpDown />
          </Box>
        </Button>
      </Popover.Trigger>
      <Portal>
        <Popover.Positioner>
          <Popover.Content
            w={{ base: 'calc(100vw - 1.5rem)', sm: '340px' }}
            p={0}
          >
            <Box p={2}>
              <InputGroup startElement={<LuSearch />}>
                <Input
                  id="project-filter"
                  size="sm"
                  placeholder="Hae projektia…"
                  value={filter}
                  onChange={e => setFilter(e.target.value)}
                  onKeyDown={e => {
                    const first = shown[0];
                    if (e.key === 'Enter' && first) {
                      choose(() => onSelect(first.id));
                    }
                  }}
                />
              </InputGroup>
            </Box>
            <Stack
              gap={0.5}
              px={1.5}
              pb={1.5}
              maxH="min(55dvh, 420px)"
              overflowY="auto"
            >
              {shown.map(project => (
                <Row
                  key={project.id}
                  selected={project.id === current?.id}
                  onClick={() => choose(() => onSelect(project.id))}
                >
                  <HStack justify="space-between" gap={3}>
                    <Stack gap={0} minW={0}>
                      <Text fontSize="sm" fontWeight="medium" truncate>
                        {project.name}
                      </Text>
                      <Text fontSize="xs" color="fg.muted" truncate>
                        {repoLabel(
                          project.repoFullName,
                          project.id,
                          backlogCounts
                        )}
                      </Text>
                    </Stack>
                    {project.id === current?.id ? <LuCheck /> : null}
                  </HStack>
                </Row>
              ))}
              {shown.length === 0 ? (
                <Text fontSize="sm" color="fg.subtle" px={2.5} py={3}>
                  Ei osumia.
                </Text>
              ) : null}
            </Stack>
            <Separator />
            <Stack gap={0.5} p={1.5}>
              <Row onClick={() => choose(onConnect)}>
                <HStack gap={2} fontSize="sm">
                  <LuPlus /> Kytke repo
                </HStack>
              </Row>
              {current ? (
                <Row onClick={() => choose(onSettings)}>
                  <HStack gap={2} fontSize="sm">
                    <LuSettings /> Projektin asetukset
                  </HStack>
                </Row>
              ) : null}
            </Stack>
          </Popover.Content>
        </Popover.Positioner>
      </Portal>
    </Popover.Root>
  );
}
