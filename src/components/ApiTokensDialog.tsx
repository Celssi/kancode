'use client';

import { useEffect, useState } from 'react';
import {
  Box,
  Button,
  Code,
  HStack,
  IconButton,
  Input,
  Spinner,
  Stack,
  Text,
} from '@chakra-ui/react';
import { LuCopy, LuTrash2 } from 'react-icons/lu';
import { api } from '@/lib/apiClient';
import { timeAgo } from '@/lib/board';
import { showError } from '@/lib/notify';
import { AppDialog } from '@/components/ui/app-dialog';
import { toaster } from '@/components/ui/toaster-instance';

interface TokenInfo {
  id: string;
  name: string;
  createdAt: number;
  lastUsedAt: number | null;
}

/** The command that adds Kancode to Claude Code with a key. */
function addCommand(token: string): string {
  return `claude mcp add --transport http kancode ${window.location.origin}/api/mcp --header "Authorization: Bearer ${token}"`;
}

/** A just-made key, shown once with the command that uses it. */
function NewToken({ token }: { token: string }) {
  const command = addCommand(token);
  const copy = async () => {
    await navigator.clipboard.writeText(command);
    toaster.success({ title: 'Komento kopioitu' });
  };
  return (
    <Stack gap={2} borderWidth="1px" borderRadius="md" p={3} bg="bg.muted">
      <Text fontSize="sm" fontWeight="medium">
        Uusi avain – kopioi nyt, sitä ei näytetä uudelleen.
      </Text>
      <Code fontSize="xs" p={2} whiteSpace="pre-wrap" wordBreak="break-all">
        {command}
      </Code>
      <Button size="sm" alignSelf="start" onClick={copy}>
        <LuCopy /> Kopioi komento
      </Button>
    </Stack>
  );
}

/** Reads the keys into state; a failure shows an empty list. */
function loadTokens(set: (tokens: TokenInfo[]) => void): Promise<void> {
  return api<{ tokens: TokenInfo[] }>('/api/tokens')
    .then(result => set(result.tokens))
    .catch((error: unknown) => {
      set([]);
      showError('Avainten haku epäonnistui', error);
    });
}

/** API keys for MCP clients such as Claude Code. */
export function ApiTokensDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [tokens, setTokens] = useState<TokenInfo[] | null>(null);
  const [name, setName] = useState('Claude Code');
  const [created, setCreated] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = () => loadTokens(setTokens);
  // The parent mounts the dialog when it opens; load the keys once.
  useEffect(() => {
    void loadTokens(setTokens);
  }, []);

  const create = async () => {
    setBusy(true);
    try {
      const { token } = await api<{ token: string }>('/api/tokens', { name });
      setCreated(token);
      await reload();
    } catch (error) {
      showError('Avaimen luonti epäonnistui', error);
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (token: TokenInfo) => {
    if (!window.confirm(`Poistetaanko avain "${token.name}"?`)) return;
    try {
      await api('/api/tokens', { id: token.id }, 'DELETE');
      await reload();
    } catch (error) {
      showError('Poisto epäonnistui', error);
    }
  };

  return (
    <AppDialog open={open} onClose={onClose} size="lg" title="API-avaimet">
      <Stack gap={4}>
        <Text fontSize="sm" color="fg.muted">
          Avaimella Claude Code (tai muu MCP-asiakas) voi lukea taulua, luoda
          tikettejä, käynnistää agentin ja hyväksyä riskiarvioita.
        </Text>
        {created ? <NewToken token={created} /> : null}
        <HStack>
          <Input
            size="sm"
            aria-label="Avaimen nimi"
            value={name}
            onChange={e => setName(e.target.value)}
          />
          <Button
            size="sm"
            colorPalette="purple"
            loading={busy}
            disabled={!name.trim()}
            onClick={create}
          >
            Luo avain
          </Button>
        </HStack>
        {tokens === null ? (
          <Spinner size="sm" />
        ) : (
          <Stack gap={2}>
            {tokens.map(token => (
              <HStack
                key={token.id}
                justify="space-between"
                borderWidth="1px"
                borderRadius="md"
                px={3}
                py={2}
              >
                <Box>
                  <Text fontSize="sm">{token.name}</Text>
                  <Text fontSize="xs" color="fg.muted">
                    Luotu {timeAgo(token.createdAt)} ·{' '}
                    {token.lastUsedAt
                      ? `käytetty ${timeAgo(token.lastUsedAt)}`
                      : 'ei käytetty'}
                  </Text>
                </Box>
                <IconButton
                  aria-label={`Poista avain ${token.name}`}
                  size="sm"
                  variant="ghost"
                  onClick={() => revoke(token)}
                >
                  <LuTrash2 />
                </IconButton>
              </HStack>
            ))}
            {tokens.length === 0 ? (
              <Text fontSize="sm" color="fg.muted">
                Ei avaimia.
              </Text>
            ) : null}
          </Stack>
        )}
      </Stack>
    </AppDialog>
  );
}
