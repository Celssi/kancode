import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { ToolSpec } from './codingTools.ts';
import type { McpServerConfig } from './mcpConfig.ts';

export interface McpToolHandle {
  spec: ToolSpec;
  call: (args: Record<string, unknown>) => Promise<string>;
  close: () => Promise<void>;
}

function textFromMcp(result: unknown): string {
  if (!result || typeof result !== 'object') return String(result ?? '');
  const content = (result as { content?: unknown }).content;
  if (!Array.isArray(content)) return JSON.stringify(result);
  return content
    .map(part => {
      if (part && typeof part === 'object' && 'text' in part) {
        return String((part as { text: unknown }).text ?? '');
      }
      return JSON.stringify(part);
    })
    .join('\n');
}

async function connect(name: string, config: McpServerConfig): Promise<Client> {
  const client = new Client({ name: `kancode-${name}`, version: '1.0.0' });
  if (config.type === 'stdio') {
    await client.connect(
      new StdioClientTransport({
        command: config.command,
        args: config.args,
        env: config.env,
      })
    );
    return client;
  }
  const url = new URL(config.url);
  if (config.type === 'sse') {
    await client.connect(
      new SSEClientTransport(url, {
        requestInit: { headers: config.headers },
      })
    );
    return client;
  }
  await client.connect(
    new StreamableHTTPClientTransport(url, {
      requestInit: { headers: config.headers },
    })
  );
  return client;
}

/** Connects project MCP servers and exposes their tools to the agent. */
export async function loadMcpTools(
  servers: Record<string, McpServerConfig>
): Promise<McpToolHandle[]> {
  const groups = await Promise.all(
    Object.entries(servers).map(async ([name, config]) => {
      const handles: McpToolHandle[] = [];
      try {
        const client = await connect(name, config);
        const listed = await client.listTools();
        for (const tool of listed.tools) {
          const toolName = `${name}__${tool.name}`.replace(
            /[^a-zA-Z0-9_]/g,
            '_'
          );
          handles.push({
            spec: {
              name: toolName,
              description: tool.description || `${name} ${tool.name}`,
              parameters: (tool.inputSchema as Record<string, unknown>) ?? {
                type: 'object',
                properties: {},
              },
            },
            call: async args =>
              textFromMcp(
                await client.callTool({ name: tool.name, arguments: args })
              ),
            close: async () => {
              await client.close();
            },
          });
        }
      } catch (error) {
        console.error(`MCP ${name} failed`, error);
      }
      return handles;
    })
  );
  return groups.flat();
}
