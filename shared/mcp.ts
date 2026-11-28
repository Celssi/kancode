import { z } from 'zod';

/*
 * MCP servers a project gives its agent. Their headers and env often hold
 * API keys, so they live in a server-only document (MCP_PRIVATE_DOC under
 * the project) and the browser only ever sees their names.
 */

export const MCP_PRIVATE_DOC = 'private/mcp';
export const MAX_MCP_SERVERS = 10;

const Name = z
  .string()
  .regex(/^[a-z0-9_-]{1,40}$/, 'Nimessä vain a–z, 0–9, - ja _.')
  .refine(name => name !== 'kancode', 'Nimi kancode on varattu.');
const Pairs = z.record(
  z.string().regex(/^[A-Za-z_][A-Za-z0-9_-]{0,100}$/),
  z.string().max(4000)
);

export const McpServerSpec = z.discriminatedUnion('type', [
  z.object({
    name: Name,
    type: z.enum(['http', 'sse']),
    url: z.string().url().max(2000),
    headers: Pairs,
  }),
  z.object({
    name: Name,
    type: z.literal('stdio'),
    command: z.string().min(1).max(500),
    args: z.array(z.string().max(1000)).max(50),
    env: Pairs,
  }),
]);
export type McpServerSpec = z.infer<typeof McpServerSpec>;

export const McpServerList = z
  .array(McpServerSpec)
  .max(MAX_MCP_SERVERS)
  .refine(
    list => new Set(list.map(s => s.name)).size === list.length,
    'Palvelinten nimet eivät saa toistua.'
  );

/** A server as the browser sees it: secret values replaced by names. */
export type McpServerView =
  | { name: string; type: 'http' | 'sse'; url: string; headerNames: string[] }
  | {
      name: string;
      type: 'stdio';
      command: string;
      args: string[];
      envNames: string[];
    };

/** Drops the secret values. Pure. */
export function redactServer(server: McpServerSpec): McpServerView {
  if (server.type === 'stdio') {
    const { env, ...rest } = server;
    return { ...rest, envNames: Object.keys(env) };
  }
  const { headers, ...rest } = server;
  return { ...rest, headerNames: Object.keys(headers) };
}

function secretsOf(server: McpServerSpec): Record<string, string> {
  return server.type === 'stdio' ? server.env : server.headers;
}

/**
 * The servers to save. A secret sent with an empty value keeps the value
 * already stored under the same server and key, so the browser can save
 * without ever having seen it. Pure.
 */
export function mergeSecrets(
  saved: McpServerSpec[],
  incoming: McpServerSpec[]
): McpServerSpec[] {
  const previous = new Map(saved.map(s => [s.name, secretsOf(s)]));
  return incoming.map(server => {
    const old = previous.get(server.name) ?? {};
    const merged = Object.fromEntries(
      Object.entries(secretsOf(server))
        .map(([key, value]) => [key, value === '' ? (old[key] ?? '') : value])
        .filter(([, value]) => value !== '')
    );
    return server.type === 'stdio'
      ? { ...server, env: merged }
      : { ...server, headers: merged };
  });
}

/** KEY=VALUE lines to pairs; "KEY" or "KEY=" means keep the saved value. Pure. */
export function parsePairs(text: string): Record<string, string> {
  const pairs: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const at = trimmed.indexOf('=');
    const key = (at === -1 ? trimmed : trimmed.slice(0, at)).trim();
    if (key) pairs[key] = at === -1 ? '' : trimmed.slice(at + 1).trim();
  }
  return pairs;
}

/** The Agent SDK's server config for a spec (its McpServerConfig). Pure. */
export function agentServerConfig(server: McpServerSpec) {
  if (server.type === 'stdio') {
    return {
      type: 'stdio' as const,
      command: server.command,
      args: server.args,
      env: server.env,
    };
  }
  return { type: server.type, url: server.url, headers: server.headers };
}
