'use client';

import {
  Badge,
  Button,
  HStack,
  IconButton,
  Menu,
  Portal,
  Stack,
  Text,
} from '@chakra-ui/react';
import { LuFolderGit2, LuPlus, LuX } from 'react-icons/lu';
import type { Project, Ticket } from '@shared/types';
import {
  MAX_REFERENCE_REPOS,
  resolveReferenceRepos,
} from '@shared/referenceRepos';

/**
 * Picks the connected repos the agent may read for examples. Changes still
 * go to the ticket's own repo only.
 */
export function ReferenceRepoPicker({
  projects,
  mainRepo,
  value,
  onChange,
}: {
  projects: Project[];
  mainRepo: string;
  value: string[];
  onChange: (next: string[]) => void;
}) {
  const chosen = new Set(value.map(name => name.toLowerCase()));
  const candidates = projects.filter(
    p =>
      p.repoFullName !== mainRepo && !chosen.has(p.repoFullName.toLowerCase())
  );
  const canAdd = value.length < MAX_REFERENCE_REPOS && candidates.length > 0;
  return (
    <Stack gap={1.5}>
      <HStack justify="space-between" gap={2}>
        <Text fontSize="xs" fontWeight="medium" color="fg.muted">
          Viiterepot (vain luku)
        </Text>
        {canAdd ? (
          <Menu.Root positioning={{ placement: 'bottom-end' }}>
            <Menu.Trigger asChild>
              <Button size="xs" variant="outline">
                <LuPlus /> Lisää
              </Button>
            </Menu.Trigger>
            <Portal>
              <Menu.Positioner>
                <Menu.Content maxH="60dvh" overflowY="auto" maxW="sm">
                  {candidates.map(candidate => (
                    <Menu.Item
                      key={candidate.id}
                      value={candidate.repoFullName}
                      onClick={() =>
                        onChange([...value, candidate.repoFullName])
                      }
                    >
                      <Text truncate flex={1}>
                        {candidate.repoFullName}
                      </Text>
                    </Menu.Item>
                  ))}
                </Menu.Content>
              </Menu.Positioner>
            </Portal>
          </Menu.Root>
        ) : null}
      </HStack>
      {value.length > 0 ? (
        <HStack gap={1.5} flexWrap="wrap">
          {value.map(name => (
            <Badge key={name} size="md" variant="subtle" gap={1} pe={0.5}>
              <LuFolderGit2 />
              {name}
              <IconButton
                aria-label={`Poista viiterepo ${name}`}
                size="2xs"
                variant="ghost"
                onClick={() => onChange(value.filter(item => item !== name))}
              >
                <LuX />
              </IconButton>
            </Badge>
          ))}
        </HStack>
      ) : null}
      <Text fontSize="xs" color="fg.subtle">
        Agentti voi lukea näitä mallina, mutta muuttaa vain tämän tiketin repoa.
        Voit myös kirjoittaa kuvaukseen esim. @omistaja/repo tai
        @projektin-nimi.
      </Text>
    </Stack>
  );
}

/** The repos the agent gets as references: the list and @-mentions. */
export function ReferenceRepoBadges({
  ticket,
  project,
  projects,
}: {
  ticket: Ticket;
  project: Project | null;
  projects: Project[];
}) {
  const references = resolveReferenceRepos(
    ticket,
    project?.repoFullName ?? '',
    projects
  );
  if (references.length === 0) return null;
  return (
    <Stack gap={2} mt={6}>
      <Text fontSize="sm" fontWeight="semibold">
        Viiterepot (vain luku)
      </Text>
      <HStack gap={1.5} flexWrap="wrap">
        {references.map(ref => (
          <Badge key={ref.id} size="md" variant="subtle" gap={1}>
            <LuFolderGit2 />
            {ref.repoFullName}
          </Badge>
        ))}
      </HStack>
    </Stack>
  );
}
