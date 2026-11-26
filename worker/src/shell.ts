import { spawn } from 'node:child_process';

export interface ShellResult {
  code: number;
  output: string;
}

/** Runs a shell command, capturing combined output (last 20k chars kept). */
export function sh(
  command: string,
  options: {
    cwd?: string;
    env?: Record<string, string>;
    timeoutMs?: number;
  } = {}
): Promise<ShellResult> {
  return new Promise(resolve => {
    const child = spawn('bash', ['-lc', command], {
      cwd: options.cwd,
      env: { ...process.env, ...options.env },
    });
    let output = '';
    const append = (chunk: Buffer) => {
      output = (output + chunk.toString()).slice(-20000);
    };
    child.stdout.on('data', append);
    child.stderr.on('data', append);
    const timer = setTimeout(
      () => {
        output += '\n[timeout]';
        child.kill('SIGKILL');
      },
      options.timeoutMs ?? 20 * 60 * 1000
    );
    child.on('close', code => {
      clearTimeout(timer);
      resolve({ code: code ?? 1, output });
    });
  });
}

/** Like sh(), but throws on a non-zero exit. Redacts the given secret. */
export async function must(
  command: string,
  options: { cwd?: string; secret?: string } = {}
): Promise<string> {
  const result = await sh(command, options);
  if (result.code !== 0) {
    const text = options.secret
      ? result.output.replaceAll(options.secret, '***')
      : result.output;
    const shown = options.secret
      ? command.replaceAll(options.secret, '***')
      : command;
    throw new Error(
      `\`${shown}\` failed (${result.code}):\n${text.slice(-3000)}`
    );
  }
  return result.output;
}
