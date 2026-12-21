import { readdir, readFile, stat, writeFile, mkdir } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { isImagePath } from './llmRetry.ts';
import { sh } from './shell.ts';

export interface ToolSpec {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ToolResult {
  text: string;
  image?: { mimeType: string; data: string };
}

const IMAGE_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
};

function insideRoot(root: string, requested: string): string {
  const full = isAbsolute(requested) ? requested : resolve(root, requested);
  const rel = relative(root, full);
  if (rel.startsWith('..') || isAbsolute(rel)) {
    throw new Error(`Path is outside the repository: ${requested}`);
  }
  return full;
}

export const CODING_TOOLS: ToolSpec[] = [
  {
    name: 'Read',
    description:
      'Read a text file or list a directory. Optional offset and limit are 1-based line numbers.',
    parameters: {
      type: 'object',
      properties: {
        file_path: { type: 'string' },
        offset: { type: 'integer' },
        limit: { type: 'integer' },
      },
      required: ['file_path'],
    },
  },
  {
    name: 'Write',
    description:
      'Create or overwrite a UTF-8 file. Parent directories are created.',
    parameters: {
      type: 'object',
      properties: {
        file_path: { type: 'string' },
        content: { type: 'string' },
      },
      required: ['file_path', 'content'],
    },
  },
  {
    name: 'Edit',
    description:
      'Replace old_string with new_string in a file. old_string must match exactly once unless replace_all is true.',
    parameters: {
      type: 'object',
      properties: {
        file_path: { type: 'string' },
        old_string: { type: 'string' },
        new_string: { type: 'string' },
        replace_all: { type: 'boolean' },
      },
      required: ['file_path', 'old_string', 'new_string'],
    },
  },
  {
    name: 'Glob',
    description: 'Find files matching a glob pattern under the repository.',
    parameters: {
      type: 'object',
      properties: {
        pattern: { type: 'string' },
        path: { type: 'string' },
      },
      required: ['pattern'],
    },
  },
  {
    name: 'Grep',
    description: 'Search file contents with ripgrep. Returns matching lines.',
    parameters: {
      type: 'object',
      properties: {
        pattern: { type: 'string' },
        path: { type: 'string' },
        glob: { type: 'string' },
      },
      required: ['pattern'],
    },
  },
  {
    name: 'Bash',
    description:
      'Run a shell command in the repository. Combined output is returned.',
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string' },
        timeout: { type: 'integer' },
      },
      required: ['command'],
    },
  },
];

function numbered(text: string, offset = 1, limit?: number): string {
  const lines = text.split('\n');
  const start = Math.max(1, offset);
  const end = limit ? Math.min(lines.length, start + limit - 1) : lines.length;
  return lines
    .slice(start - 1, end)
    .map((line, i) => `${String(start + i).padStart(6, ' ')}\t${line}`)
    .join('\n');
}

async function walkGlob(root: string, pattern: string): Promise<string[]> {
  const { glob } = await import('node:fs/promises');
  const matches: string[] = [];
  for await (const entry of glob(pattern, { cwd: root })) {
    matches.push(String(entry));
    if (matches.length >= 200) break;
  }
  return matches;
}

export async function runCodingTool(
  cwd: string,
  name: string,
  args: Record<string, unknown>,
  options: { allowWrite: boolean; allowBash: boolean; allowImages: boolean }
): Promise<ToolResult> {
  if (name === 'Read') {
    const path = insideRoot(cwd, String(args.file_path ?? ''));
    const info = await stat(path);
    if (info.isDirectory()) {
      const entries = await readdir(path);
      return { text: entries.join('\n') || '(empty directory)' };
    }
    if (isImagePath(path)) {
      if (!options.allowImages) {
        return {
          text: 'This local model cannot view images. Do not open image files; use the code, file names and text instead.',
        };
      }
      const ext = path.split('.').pop()?.toLowerCase() ?? '';
      const mimeType = IMAGE_MIME[ext] ?? 'image/png';
      const data = (await readFile(path)).toString('base64');
      return {
        text: `Image ${relative(cwd, path)}`,
        image: { mimeType, data },
      };
    }
    const text = await readFile(path, 'utf8');
    const offset = typeof args.offset === 'number' ? args.offset : 1;
    const limit = typeof args.limit === 'number' ? args.limit : undefined;
    return { text: numbered(text, offset, limit).slice(0, 80_000) };
  }

  if (name === 'Write') {
    if (!options.allowWrite)
      return { text: 'Write is not allowed in this run.' };
    const path = insideRoot(cwd, String(args.file_path ?? ''));
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, String(args.content ?? ''), 'utf8');
    return { text: `Wrote ${relative(cwd, path)}` };
  }

  if (name === 'Edit') {
    if (!options.allowWrite)
      return { text: 'Edit is not allowed in this run.' };
    const path = insideRoot(cwd, String(args.file_path ?? ''));
    const current = await readFile(path, 'utf8');
    const oldString = String(args.old_string ?? '');
    const newString = String(args.new_string ?? '');
    if (!oldString) return { text: 'old_string is empty.' };
    const count = current.split(oldString).length - 1;
    if (count === 0) return { text: 'old_string was not found.' };
    if (count > 1 && args.replace_all !== true) {
      return {
        text: `old_string matched ${count} times; set replace_all or use a unique string.`,
      };
    }
    const next =
      args.replace_all === true
        ? current.split(oldString).join(newString)
        : current.replace(oldString, newString);
    await writeFile(path, next, 'utf8');
    return { text: `Edited ${relative(cwd, path)}` };
  }

  if (name === 'Glob') {
    const root = args.path ? insideRoot(cwd, String(args.path)) : cwd;
    const matches = await walkGlob(root, String(args.pattern ?? '*'));
    return { text: matches.join('\n') || '(no matches)' };
  }

  if (name === 'Grep') {
    const target = args.path ? insideRoot(cwd, String(args.path)) : cwd;
    const glob =
      typeof args.glob === 'string'
        ? ` --glob ${JSON.stringify(args.glob)}`
        : '';
    const result = await sh(
      `rg -n --hidden --glob '!.git'${glob} -- ${JSON.stringify(String(args.pattern ?? ''))} ${JSON.stringify(target)}`,
      { cwd, timeoutMs: 30_000, login: false }
    );
    return { text: (result.output || '(no matches)').slice(0, 80_000) };
  }

  if (name === 'Bash') {
    if (!options.allowBash) return { text: 'Bash is not allowed in this run.' };
    const timeout =
      typeof args.timeout === 'number' && args.timeout > 0
        ? Math.min(args.timeout, 10 * 60_000)
        : 120_000;
    const result = await sh(String(args.command ?? ''), {
      cwd,
      timeoutMs: timeout,
    });
    return { text: `exit ${result.code}\n${result.output}`.slice(0, 80_000) };
  }

  return { text: `Unknown tool ${name}` };
}
