'use client';

import { Checkbox, Stack, Text } from '@chakra-ui/react';
import {
  keptReferenceRepos,
  MAX_REFERENCE_REPOS,
} from '@shared/referenceRepos';
import type { Project } from '@shared/types';

/** Other connected repos the agent may read as examples. */
export function ReferenceReposField({
  projects,
  currentProjectId,
  value,
  onChange,
}: {
  projects: Project[];
  currentProjectId: string;
  value: string[];
  onChange: (repos: string[]) => void;
}) {
  const choices = projects.filter(project => project.id !== currentProjectId);
  if (choices.length === 0) return null;
  const selected = new Set(value);
  const atLimit = selected.size >= MAX_REFERENCE_REPOS;
  return (
    <Stack gap={1.5}>
      <Text fontSize="xs" fontWeight="medium" color="fg.muted">
        Viiterepot (vain luku)
      </Text>
      <Text fontSize="xs" color="fg.subtle">
        Agentti lukee näitä malliksi eikä muuta niitä. Enintään{' '}
        {MAX_REFERENCE_REPOS}. Voit myös kirjoittaa kuvaukseen @omistaja/repo
        tai @projektinimi.
      </Text>
      <Stack gap={1} maxH="160px" overflowY="auto">
        {choices.map(project => {
          const checked = selected.has(project.repoFullName);
          return (
            <Checkbox.Root
              key={project.id}
              size="sm"
              checked={checked}
              disabled={!checked && atLimit}
              onCheckedChange={() => {
                const next = checked
                  ? value.filter(repo => repo !== project.repoFullName)
                  : [...value, project.repoFullName];
                onChange(keptReferenceRepos(next, projects, currentProjectId));
              }}
            >
              <Checkbox.HiddenInput />
              <Checkbox.Control />
              <Checkbox.Label>
                {project.name} ({project.repoFullName})
              </Checkbox.Label>
            </Checkbox.Root>
          );
        })}
      </Stack>
    </Stack>
  );
}
