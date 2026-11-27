'use client';

import { useEffect, useState } from 'react';
import {
  Badge,
  Button,
  HStack,
  Input,
  Link,
  Spinner,
  Stack,
  Text,
} from '@chakra-ui/react';
import { LuExternalLink, LuGithub, LuLock } from 'react-icons/lu';
import { api } from '@/lib/apiClient';
import { toaster } from '@/components/ui/toaster-instance';
import { showError } from '@/lib/notify';
import { errorMessage } from '@shared/errors';
import { AppDialog } from '@/components/ui/app-dialog';

interface RepoOption {
  fullName: string;
  installationId: number;
  defaultBranch: string;
  private: boolean;
}

export function ConnectRepoDialog({
  open,
  connected,
  onClose,
  onConnected,
}: {
  open: boolean;
  connected: string[];
  onClose: () => void;
  onConnected: (projectId: string) => void;
}) {
  const [data, setData] = useState<{
    installUrl: string | null;
    repos: RepoOption[];
    error?: string;
  } | null>(null);
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  // The parent remounts this dialog (new key) every time it opens, so
  // `data` starts as null and the list is fetched fresh.
  useEffect(() => {
    if (!open) return;
    api<{ installUrl: string | null; repos: RepoOption[]; error?: string }>(
      '/api/github/repos'
    )
      .then(setData)
      .catch(error =>
        setData({ installUrl: null, repos: [], error: errorMessage(error) })
      );
  }, [open]);

  const connectedSet = new Set(connected);

  const connect = async (repo: RepoOption) => {
    setBusy(repo.fullName);
    try {
      const { id } = await api<{ id: string }>('/api/projects', {
        repoFullName: repo.fullName,
        installationId: repo.installationId,
      });
      onConnected(id);
      toaster.success({ title: `${repo.fullName} kytketty` });
    } catch (error) {
      showError('Kytkentä epäonnistui', error);
    } finally {
      setBusy(null);
    }
  };

  const repos = (data?.repos ?? []).filter(r =>
    r.fullName.toLowerCase().includes(filter.toLowerCase())
  );

  return (
    <AppDialog
      open={open}
      onClose={onClose}
      size="md"
      title="Kytke GitHub-repo"
      footer={
        <>
          <Button onClick={onClose}>Valmis</Button>
        </>
      }
    >
      <Stack gap={3}>
        {data?.installUrl ? (
          <Text fontSize="sm" color="fg.muted">
            Puuttuuko repo?{' '}
            <Link href={data.installUrl} target="_blank" color="purple.fg">
              Anna Kancode-appille pääsy <LuExternalLink />
            </Link>
          </Text>
        ) : null}
        {data?.error ? (
          <Text color="red.fg" fontSize="sm">
            {data.error}
          </Text>
        ) : null}
        <Input
          placeholder="Hae…"
          value={filter}
          onChange={e => setFilter(e.target.value)}
        />
        {data === null ? <Spinner /> : null}
        <Stack gap={1} maxH="55vh" overflowY="auto">
          {repos.map(repo => {
            const isConnected = connectedSet.has(repo.fullName);
            return (
              <HStack
                key={repo.fullName}
                justify="space-between"
                px={3}
                py={2}
                borderRadius="lg"
                _hover={{ bg: 'bg.muted' }}
              >
                <HStack gap={2} minW={0}>
                  <LuGithub />
                  <Text fontSize="sm" truncate>
                    {repo.fullName}
                  </Text>
                  {repo.private ? <LuLock size={12} /> : null}
                </HStack>
                {isConnected ? (
                  <Badge>Kytketty</Badge>
                ) : (
                  <Button
                    size="xs"
                    colorPalette="purple"
                    loading={busy === repo.fullName}
                    onClick={() => connect(repo)}
                  >
                    Kytke
                  </Button>
                )}
              </HStack>
            );
          })}
          {data && repos.length === 0 && !data.error ? (
            <Text fontSize="sm" color="fg.subtle">
              Ei repoja.
            </Text>
          ) : null}
        </Stack>
      </Stack>
    </AppDialog>
  );
}
