import { randomUUID } from 'node:crypto';
import { GoogleGenAI, ThinkingLevel, type Content } from '@google/genai';
import type { LlmProvider } from '../../shared/types.ts';
import { resolveLlmConfig } from '../../shared/llm.ts';
import { CODING_TOOLS, runCodingTool, type ToolSpec } from './codingTools.ts';
import { loadMcpTools } from './mcpTools.ts';
import type { McpServerConfig } from './mcpConfig.ts';
import { billedOutputTokens, estimateCost, overBudget } from './cost.ts';
import { runAbort } from './ownership.ts';

export interface LoopTool {
  spec: ToolSpec;
  run: (args: Record<string, unknown>) => Promise<string>;
}

export interface LoopResult {
  text: string;
  turns: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  sessionId: string;
  isError: boolean;
}

interface SessionState {
  gemini: Content[];
  ollama: Array<Record<string, unknown>>;
}

const sessions = new Map<string, SessionState>();

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function geminiClient() {
  const llm = resolveLlmConfig(process.env);
  return new GoogleGenAI({
    enterprise: true,
    project: llm.geminiProject,
    location: llm.geminiLocation,
  });
}

async function runNamedTool(
  tools: LoopTool[],
  name: string,
  args: Record<string, unknown>
): Promise<string> {
  const tool = tools.find(item => item.spec.name === name);
  if (!tool) return `Unknown tool ${name}`;
  try {
    return await tool.run(args);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

async function runGeminiLoop(options: {
  model: string;
  system: string;
  prompt: string;
  tools: LoopTool[];
  maxTurns: number;
  remainingBudgetUsd?: number;
  session: SessionState;
  onText?: (text: string) => void;
  onTool?: (name: string, args: Record<string, unknown>) => void;
}): Promise<Omit<LoopResult, 'sessionId'>> {
  const client = geminiClient();
  const declarations = options.tools.map(tool => ({
    name: tool.spec.name,
    description: tool.spec.description,
    parametersJsonSchema: tool.spec.parameters,
  }));
  if (options.session.gemini.length === 0) {
    options.session.gemini.push({
      role: 'user',
      parts: [{ text: options.prompt }],
    });
  } else {
    options.session.gemini.push({
      role: 'user',
      parts: [{ text: options.prompt }],
    });
  }

  let inputTokens = 0;
  let outputTokens = 0;
  let turns = 0;
  let text = '';

  for (let step = 0; step < options.maxTurns; step++) {
    if (runAbort.signal.aborted) {
      return {
        text: text || 'Ajo keskeytettiin.',
        turns,
        inputTokens,
        outputTokens,
        costUsd: estimateCost(options.model, inputTokens, outputTokens),
        isError: true,
      };
    }
    const spent = estimateCost(options.model, inputTokens, outputTokens);
    if (overBudget(options.remainingBudgetUsd, spent)) {
      return {
        text: text || 'Ajon budjetti tuli täyteen.',
        turns,
        inputTokens,
        outputTokens,
        costUsd: spent,
        isError: true,
      };
    }
    const response = await client.models.generateContent({
      model: options.model,
      contents: options.session.gemini,
      config: {
        systemInstruction: options.system,
        tools: declarations.length
          ? [{ functionDeclarations: declarations }]
          : undefined,
        thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
        abortSignal: runAbort.signal,
      },
    });
    turns += 1;
    inputTokens += response.usageMetadata?.promptTokenCount ?? 0;
    outputTokens += billedOutputTokens(response.usageMetadata ?? {});
    const content = response.candidates?.[0]?.content;
    if (content) options.session.gemini.push(content);

    const calls = response.functionCalls ?? [];
    const visible = response.text?.trim() ?? '';
    if (visible) {
      text = visible;
      options.onText?.(visible);
    }
    if (calls.length === 0) {
      return {
        text,
        turns,
        inputTokens,
        outputTokens,
        costUsd: estimateCost(options.model, inputTokens, outputTokens),
        isError: false,
      };
    }

    const afterTurn = estimateCost(options.model, inputTokens, outputTokens);
    if (overBudget(options.remainingBudgetUsd, afterTurn)) {
      return {
        text: text || 'Ajon budjetti tuli täyteen.',
        turns,
        inputTokens,
        outputTokens,
        costUsd: afterTurn,
        isError: true,
      };
    }

    const parts = [];
    for (const call of calls) {
      const name = call.name ?? '';
      const args = asRecord(call.args);
      options.onTool?.(name, args);
      // Tools share the working tree, so they must run one after another.
      // react-doctor-disable-next-line react-doctor/async-await-in-loop
      const output = await runNamedTool(options.tools, name, args);
      parts.push({
        functionResponse: {
          name,
          response: { output },
        },
      });
    }
    options.session.gemini.push({ role: 'user', parts });
  }

  return {
    text: text || 'Agentti ylitti vuororajan.',
    turns,
    inputTokens,
    outputTokens,
    costUsd: estimateCost(options.model, inputTokens, outputTokens),
    isError: true,
  };
}

async function ollamaChat(
  base: string,
  body: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const response = await fetch(`${base.replace(/\/+$/, '')}/api/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: runAbort.signal,
  });
  if (!response.ok) {
    throw new Error(`Ollama ${response.status}: ${await response.text()}`);
  }
  return asRecord(await response.json());
}

async function runOllamaLoop(options: {
  model: string;
  system: string;
  prompt: string;
  tools: LoopTool[];
  maxTurns: number;
  session: SessionState;
  onText?: (text: string) => void;
  onTool?: (name: string, args: Record<string, unknown>) => void;
}): Promise<Omit<LoopResult, 'sessionId'>> {
  const llm = resolveLlmConfig(process.env);
  const base = llm.ollamaBaseUrl ?? 'http://127.0.0.1:11434';
  if (options.session.ollama.length === 0) {
    options.session.ollama.push({ role: 'system', content: options.system });
  }
  options.session.ollama.push({ role: 'user', content: options.prompt });

  const tools = options.tools.map(tool => ({
    type: 'function',
    function: {
      name: tool.spec.name,
      description: tool.spec.description,
      parameters: tool.spec.parameters,
    },
  }));

  let inputTokens = 0;
  let outputTokens = 0;
  let turns = 0;
  let text = '';

  for (let step = 0; step < options.maxTurns; step++) {
    const payload = await ollamaChat(base, {
      model: options.model,
      messages: options.session.ollama,
      tools,
      stream: false,
    });
    turns += 1;
    inputTokens += Number(payload.prompt_eval_count ?? 0);
    outputTokens += Number(payload.eval_count ?? 0);
    const message = asRecord(payload.message);
    options.session.ollama.push(message);
    const visible = String(message.content ?? '').trim();
    if (visible) {
      text = visible;
      options.onText?.(visible);
    }
    const calls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
    if (calls.length === 0) {
      return {
        text,
        turns,
        inputTokens,
        outputTokens,
        costUsd: 0,
        isError: false,
      };
    }
    for (const raw of calls) {
      const call = asRecord(raw);
      const fn = asRecord(call.function);
      const name = String(fn.name ?? '');
      const args =
        typeof fn.arguments === 'string'
          ? asRecord(JSON.parse(fn.arguments || '{}'))
          : asRecord(fn.arguments);
      options.onTool?.(name, args);
      // Tools share the working tree, so they must run one after another.
      // react-doctor-disable-next-line react-doctor/async-await-in-loop
      const output = await runNamedTool(options.tools, name, args);
      options.session.ollama.push({
        role: 'tool',
        content: output,
        tool_name: name,
      });
    }
  }

  return {
    text: text || 'Agentti ylitti vuororajan.',
    turns,
    inputTokens,
    outputTokens,
    costUsd: 0,
    isError: true,
  };
}

export async function runAgentLoop(options: {
  cwd: string;
  prompt: string;
  system: string;
  model: string;
  provider: LlmProvider;
  maxTurns: number;
  remainingBudgetUsd?: number;
  resume?: string | null;
  extraTools?: LoopTool[];
  mcpServers?: Record<string, McpServerConfig>;
  allowWrite: boolean;
  allowBash: boolean;
  onText?: (text: string) => void;
  onTool?: (name: string, args: Record<string, unknown>) => void;
}): Promise<LoopResult> {
  const sessionId =
    options.resume && sessions.has(options.resume)
      ? options.resume
      : randomUUID();
  const session = sessions.get(sessionId) ?? { gemini: [], ollama: [] };
  sessions.set(sessionId, session);

  const mcp = await loadMcpTools(options.mcpServers ?? {});
  const coding: LoopTool[] = CODING_TOOLS.map(spec => ({
    spec,
    run: async args => {
      const result = await runCodingTool(options.cwd, spec.name, args, {
        allowWrite: options.allowWrite,
        allowBash: options.allowBash,
        allowImages: options.provider !== 'ollama',
      });
      return result.image
        ? `${result.text}\n[image ${result.image.mimeType}, ${result.image.data.length} base64 chars]`
        : result.text;
    },
  }));
  const tools = [
    ...coding,
    ...(options.extraTools ?? []),
    ...mcp.map(handle => ({
      spec: handle.spec,
      run: handle.call,
    })),
  ];

  try {
    const result =
      options.provider === 'ollama'
        ? await runOllamaLoop({ ...options, tools, session })
        : await runGeminiLoop({
            ...options,
            tools,
            session,
            remainingBudgetUsd: options.remainingBudgetUsd,
          });
    return { ...result, sessionId };
  } catch (error) {
    return {
      text: error instanceof Error ? error.message : String(error),
      turns: 0,
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      sessionId,
      isError: true,
    };
  } finally {
    await Promise.all(mcp.map(handle => handle.close().catch(() => undefined)));
  }
}
