'use client';

import { useState } from 'react';
import {
  Badge,
  Box,
  Button,
  Field,
  HStack,
  IconButton,
  Input,
  NativeSelect,
  Stack,
  Text,
  Textarea,
} from '@chakra-ui/react';
import { LuPlus, LuTrash2 } from 'react-icons/lu';
import {
  parsePairs,
  type McpServerSpec,
  type McpServerView,
} from '@shared/mcp';
import { api } from '@/lib/apiClient';
import { showError } from '@/lib/notify';
import { toaster } from '@/components/ui/toaster-instance';

/** One server in the form; secrets are KEY=VALUE lines. */
interface Draft {
  id: number;
  name: string;
  type: McpServerSpec['type'];
  url: string;
  command: string;
  args: string;
  secrets: string;
}

let nextId = 0;

function draftOf(view: McpServerView | null): Draft {
  nextId += 1;
  if (!view) {
    return {
      id: nextId,
      name: '',
      type: 'http',
      url: '',
      command: '',
      args: '',
      secrets: '',
    };
  }
  const names = view.type === 'stdio' ? view.envNames : view.headerNames;
  return {
    id: nextId,
    name: view.name,
    type: view.type,
    url: view.type === 'stdio' ? '' : view.url,
    command: view.type === 'stdio' ? view.command : '',
    args: view.type === 'stdio' ? view.args.join('\n') : '',
    // Saved values are never sent back: "KEY=" keeps the saved one.
    secrets: names.map(name => `${name}=`).join('\n'),
  };
}

function specOf(draft: Draft): McpServerSpec {
  const secrets = parsePairs(draft.secrets);
  const name = draft.name.trim();
  if (draft.type === 'stdio') {
    return {
      name,
      type: 'stdio',
      command: draft.command.trim(),
      args: draft.args
        .split('\n')
        .map(arg => arg.trim())
        .filter(Boolean),
      env: secrets,
    };
  }
  return { name, type: draft.type, url: draft.url.trim(), headers: secrets };
}

function ServerForm({
  draft,
  onChange,
  onRemove,
}: {
  draft: Draft;
  onChange: (draft: Draft) => void;
  onRemove: () => void;
}) {
  const stdio = draft.type === 'stdio';
  return (
    <Stack gap={2} borderWidth="1px" borderRadius="md" p={3}>
      <HStack gap={2}>
        <Input
          size="sm"
          aria-label="Palvelimen nimi"
          placeholder="nimi (a-z, 0-9, -)"
          value={draft.name}
          onChange={e => onChange({ ...draft, name: e.target.value })}
        />
        <NativeSelect.Root size="sm" width="32">
          <NativeSelect.Field
            aria-label="Tyyppi"
            value={draft.type}
            onChange={e =>
              onChange({ ...draft, type: e.target.value as Draft['type'] })
            }
          >
            <option value="http">HTTP</option>
            <option value="sse">SSE</option>
            <option value="stdio">stdio</option>
          </NativeSelect.Field>
          <NativeSelect.Indicator />
        </NativeSelect.Root>
        <IconButton
          aria-label="Poista palvelin"
          size="sm"
          variant="ghost"
          onClick={onRemove}
        >
          <LuTrash2 />
        </IconButton>
      </HStack>
      {stdio ? (
        <>
          <Input
            size="sm"
            fontFamily="mono"
            aria-label="Komento"
            placeholder="npx"
            value={draft.command}
            onChange={e => onChange({ ...draft, command: e.target.value })}
          />
          <Textarea
            size="sm"
            fontFamily="mono"
            aria-label="Argumentit"
            placeholder={'-y\n@scope/mcp-server'}
            value={draft.args}
            onChange={e => onChange({ ...draft, args: e.target.value })}
          />
        </>
      ) : (
        <Input
          size="sm"
          fontFamily="mono"
          aria-label="URL"
          placeholder="https://…/mcp"
          value={draft.url}
          onChange={e => onChange({ ...draft, url: e.target.value })}
        />
      )}
      <Textarea
        size="sm"
        fontFamily="mono"
        aria-label={stdio ? 'Ympäristömuuttujat' : 'Otsakkeet'}
        placeholder={stdio ? 'API_KEY=…' : 'Authorization=Bearer …'}
        value={draft.secrets}
        onChange={e => onChange({ ...draft, secrets: e.target.value })}
      />
    </Stack>
  );
}

/**
 * The agent's MCP servers for a project. Their secrets go to a
 * server-only document; the form shows only their names.
 */
export function McpServersEditor({
  projectId,
  names,
}: {
  projectId: string;
  names: string[];
}) {
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setBusy(true);
    try {
      const { servers } = await api<{ servers: McpServerView[] }>(
        `/api/projects/${projectId}/mcp`
      );
      setDrafts(servers.map(draftOf));
    } catch (error) {
      showError('MCP-palvelimien haku epäonnistui', error);
    } finally {
      setBusy(false);
    }
  };

  const save = async (list: Draft[]) => {
    setBusy(true);
    try {
      await api(
        `/api/projects/${projectId}/mcp`,
        { servers: list.map(specOf) },
        'PUT'
      );
      toaster.success({ title: 'MCP-palvelimet tallennettu' });
      setDrafts(null);
    } catch (error) {
      showError('Tallennus epäonnistui', error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Field.Root>
      <Field.Label>MCP-palvelimet agentille</Field.Label>
      {drafts === null ? (
        <HStack gap={2} flexWrap="wrap">
          {names.length === 0 ? (
            <Text fontSize="sm" color="fg.muted">
              Ei palvelimia.
            </Text>
          ) : (
            names.map(name => (
              <Badge key={name} variant="outline">
                {name}
              </Badge>
            ))
          )}
          <Button size="xs" variant="outline" loading={busy} onClick={load}>
            Muokkaa
          </Button>
        </HStack>
      ) : (
        <Stack gap={3} w="full">
          {drafts.map(draft => (
            <ServerForm
              key={draft.id}
              draft={draft}
              onChange={next =>
                setDrafts(list =>
                  (list ?? []).map(d => (d.id === draft.id ? next : d))
                )
              }
              onRemove={() =>
                setDrafts(list => (list ?? []).filter(d => d.id !== draft.id))
              }
            />
          ))}
          <HStack justify="space-between">
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                setDrafts(list => [...(list ?? []), draftOf(null)])
              }
            >
              <LuPlus /> Lisää palvelin
            </Button>
            <HStack gap={2}>
              <Button size="sm" variant="ghost" onClick={() => setDrafts(null)}>
                Peru
              </Button>
              <Button
                size="sm"
                colorPalette="purple"
                loading={busy}
                onClick={() => save(drafts)}
              >
                Tallenna palvelimet
              </Button>
            </HStack>
          </HStack>
          <Box fontSize="xs" color="fg.muted">
            Otsakkeet ja ympäristömuuttujat muodossa AVAIN=arvo. Tallennettuja
            arvoja ei näytetä: rivi AVAIN= säilyttää vanhan arvon. Palvelimet
            tallennetaan heti, erillään projektin muista asetuksista.
          </Box>
        </Stack>
      )}
    </Field.Root>
  );
}
