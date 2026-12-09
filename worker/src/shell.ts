import { spawn } from 'node:child_process';
import { agentEnv } from './childEnv.ts';

export interface ShellResult {
  code: number;
  output: string;
}

/**
 * Runs a shell command, capturing combined output (last 20k chars kept).
 * A login shell by default, so project commands get the user's PATH (nvm
 * etc.); `login: false` skips loading the profile, for plain git calls.
 * Project commands are untrusted, so the runner's secrets stay out of the
 * environment (git gets its token in the command, not the environment).
 */
export function sh(
  command: string,
  options: {
    cwd?: string;
    env?: Record<string, string>;
    timeoutMs?: number;
    login?: boolean;
  } = {}
): Promise<ShellResult> {
  return new Promise(resolve => {
    const flag = options.login === false ? '-c' : '-lc';
    const child = spawn('bash', [flag, command], {
      cwd: options.cwd,
      env: { ...agentEnv(process.env), ...options.env },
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

/** Like sh(), but throws on a non-zero exit. Redacts the given secrets. */
export async function must(
  command: string,
  options: {
    cwd?: string;
    secret?: string | readonly string[];
    login?: boolean;
  } = {}
): Promise<string> {
  const result = await sh(command, options);
  if (result.code !== 0) {
    throw new Error(
      `\`${redact(command, options.secret)}\` failed (${result.code}):\n${redact(result.output, options.secret).slice(-3000)}`
    );
  }
  return result.output;
}

function redact(text: string, secret?: string | readonly string[]): string {
  const secrets = typeof secret === 'string' ? [secret] : (secret ?? []);
  return secrets
    .filter(item => item.length > 0)
    .reduce((out, item) => out.replaceAll(item, '***'), text);
}
