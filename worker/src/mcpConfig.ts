/** MCP server config the runner gives the coding agent. */
export type McpServerConfig =
  | {
      type: 'stdio';
      command: string;
      args: string[];
      env: Record<string, string>;
    }
  | {
      type: 'http' | 'sse';
      url: string;
      headers: Record<string, string>;
    };
