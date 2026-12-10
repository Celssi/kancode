'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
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
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { toaster } from '@/components/ui/toaster-instance';

interface TokenInfo {
  id: string;
  name: string;
  createdAt: number;
  lastUsedAt: number | null;
}

interface ConnectionInfo {
  clientId: string;
  clientName: string;
  createdAt: number;
  lastUsedAt: number | null;
}

interface Credentials {
  tokens: TokenInfo[];
  connections: ConnectionInfo[];
}

/** The credential a confirmation dialog is asking about. */
type PendingRemoval =
  | { kind: 'token'; item: TokenInfo }
  | { kind: 'connection'; item: ConnectionInfo };

const NO_CREDENTIALS: Credentials = { tokens: [], connections: [] };

/** One key or connection: its name, when it was made and last used. */
function CredentialRow({
  name,
  createdAt,
  lastUsedAt,
  removeLabel,
  onRemove,
}: {
  name: string;
  createdAt: number;
  lastUsedAt: number | null;
  removeLabel: string;
  onRemove: () => void;
}) {
  return (
    <HStack
      justify="space-between"
      borderWidth="1px"
      borderRadius="md"
      px={3}
      py={2}
    >
      <Box>
        <Text fontSize="sm">{name}</Text>
        <Text fontSize="xs" color="fg.muted">
          Luotu {timeAgo(createdAt)} ·{' '}
          {lastUsedAt ? `käytetty ${timeAgo(lastUsedAt)}` : 'ei käytetty'}
        </Text>
      </Box>
      <IconButton
        aria-label={removeLabel}
        size="sm"
        variant="ghost"
        onClick={onRemove}
      >
        <LuTrash2 />
      </IconButton>
    </HStack>
  );
}

// The origin never changes while the page is open.
const noSubscription = () => () => {};

/** The MCP endpoint, with a copy button, for OAuth clients such as claude.ai. */
function OAuthUrl() {
  const origin = useSyncExternalStore(
    noSubscription,
    () => window.location.origin,
    () => ''
  );
  const url = `${origin}/api/mcp`;
  const copy = async () => {
    await navigator.clipboard.writeText(url);
    toaster.success({ title: 'Osoite kopioitu' });
  };
  return (
    <HStack gap={2}>
      <Code fontSize="xs" p={2} flex={1} wordBreak="break-all">
        {url}
      </Code>
      <IconButton
        aria-label="Kopioi osoite"
        size="sm"
        variant="outline"
        onClick={copy}
      >
        <LuCopy />
      </IconButton>
    </HStack>
  );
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

/** Reads the keys and connections into state; a failure shows empty lists. */
function loadTokens(set: (credentials: Credentials) => void): Promise<void> {
  return api<Credentials>('/api/tokens')
    .then(result => set(result))
    .catch((error: unknown) => {
      set(NO_CREDENTIALS);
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
  const [credentials, setCredentials] = useState<Credentials | null>(null);
  const [name, setName] = useState('Claude Code');
  const [created, setCreated] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<PendingRemoval | null>(null);

  const reload = () => loadTokens(setCredentials);
  // The parent mounts the dialog when it opens; load the keys once.
  useEffect(() => {
    void loadTokens(setCredentials);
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
    setPending(null);
    try {
      await api('/api/tokens', { id: token.id }, 'DELETE');
      await reload();
    } catch (error) {
      showError('Poisto epäonnistui', error);
    }
  };

  const disconnect = async (connection: ConnectionInfo) => {
    setPending(null);
    try {
      await api('/api/tokens', { clientId: connection.clientId }, 'DELETE');
      await reload();
    } catch (error) {
      showError('Yhteyden katkaisu epäonnistui', error);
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
        {credentials === null ? (
          <Spinner size="sm" />
        ) : (
          <Stack gap={2}>
            {credentials.tokens.map(token => (
              <CredentialRow
                key={token.id}
                name={token.name}
                createdAt={token.createdAt}
                lastUsedAt={token.lastUsedAt}
                removeLabel={`Poista avain ${token.name}`}
                onRemove={() => setPending({ kind: 'token', item: token })}
              />
            ))}
            {credentials.tokens.length === 0 ? (
              <Text fontSize="sm" color="fg.muted">
                Ei avaimia.
              </Text>
            ) : null}
          </Stack>
        )}
        <Stack gap={2} pt={2}>
          <Text fontSize="sm" fontWeight="semibold">
            OAuth-yhteydet
          </Text>
          <Text fontSize="sm" color="fg.muted">
            claude.ai:n connector ja muut OAuthia tukevat asiakkaat eivät
            tarvitse avainta: lisää alla oleva osoite, kirjaudu ja salli yhteys.
          </Text>
          <OAuthUrl />
          {credentials?.connections.map(connection => (
            <CredentialRow
              key={connection.clientId}
              name={connection.clientName}
              createdAt={connection.createdAt}
              lastUsedAt={connection.lastUsedAt}
              removeLabel={`Katkaise yhteys ${connection.clientName}`}
              onRemove={() =>
                setPending({ kind: 'connection', item: connection })
              }
            />
          ))}
        </Stack>
      </Stack>
      <ConfirmDialog
        open={pending !== null}
        title={
          pending?.kind === 'token'
            ? `Poistetaanko avain "${pending.item.name}"?`
            : `Katkaistaanko yhteys "${pending?.item.clientName}"?`
        }
        confirmLabel={pending?.kind === 'connection' ? 'Katkaise' : 'Poista'}
        onConfirm={() => {
          const action = pending;
          setPending(null);
          if (action?.kind === 'token') void revoke(action.item);
          else if (action?.kind === 'connection') void disconnect(action.item);
        }}
        onCancel={() => setPending(null)}
      />
    </AppDialog>
  );
}
