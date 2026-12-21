import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  spawn,
  type ChildProcess,
  type SpawnOptions,
} from 'node:child_process';
import { JobsClient } from '@google-cloud/run';
import {
  deploymentRunnerExecutor,
  type Env,
  resolveLlmConfig,
  llmEnvOverrides,
} from './llm.ts';
import { RUNNER_SECRET_ENV } from './runnerAuth.ts';

const PROJECT = process.env.RUNNER_PROJECT_ID || 'celssi';
const REGION = process.env.RUNNER_REGION || 'europe-north1';
const JOB = process.env.RUNNER_JOB || 'kancode-runner';

let client: JobsClient | null = null;

/** Starts the runner for a run; `secret` is its `RUNNER_SECRET_ENV`. */
export type StartRunnerJob = (
  runId: string,
  secret: string
) => Promise<string | null>;

export type SpawnRunner = (
  command: string,
  args: string[],
  options: SpawnOptions
) => ChildProcess;

export interface RunnerStarterDeps {
  spawn?: SpawnRunner;
  runCloudJob?: typeof runCloudRunJob;
}

function repoRoot(env: Env): string {
  return env.KANCODE_REPO_ROOT?.trim() || process.cwd();
}

/** Keys safe to merge from `.env.local` (single-line); skips multiline secrets like PEMs. */
const RUNNER_ENV_FILE_KEYS = [
  'KANCODE_LLM_PROVIDER',
  'KANCODE_RUNNER_EXECUTOR',
  'KANCODE_MAX_CONCURRENT_RUNS',
  'KANCODE_REPO_ROOT',
  'KANCODE_ENV_FILE',
  'KANCODE_DISPATCH_INTERVAL_MS',
  'GEMINI_MODEL',
  'GEMINI_REVIEW_MODEL',
  'GOOGLE_CLOUD_PROJECT',
  'GOOGLE_CLOUD_GEMINI_LOCATION',
  'OLLAMA_MODEL',
  'OLLAMA_BASE_URL',
  'CLAUDE_MODEL',
  'CLAUDE_REVIEW_MODEL',
  'ANTHROPIC_BASE_URL',
  'KANCODE_OLLAMA_PROMPT_ATTEMPTS',
  'KANCODE_OLLAMA_AUTO_REQUEUE_MAX',
  'KANCODE_OLLAMA_RETRY_BACKOFF_MS',
  'KANCODE_OLLAMA_IMPLEMENT_EFFORT',
  'KANCODE_OLLAMA_ASSESS_EFFORT',
  'KANCODE_OLLAMA_REVIEW_EFFORT',
  'KANCODE_WIP_CHECKPOINT_MS',
  'KANCODE_REUSE_CHECKOUT',
  'KANCODE_OLLAMA_REVIEW_FIX_ROUNDS',
  'KANCODE_OLLAMA_SEPARATE_ASSESS',
  'KANCODE_OLLAMA_KEEP_ALIVE',
  'KANCODE_RUNNER_LOG_DIR',
] as const;

/** Merges `.env.local` LLM/runner keys (Next and long-lived dispatchers omit them). */
export function runnerDeploymentEnv(base: Env = process.env): Env {
  const fileEnv = readDotEnvFile(repoRoot(base), base);
  const picked: Record<string, string> = {};
  for (const key of RUNNER_ENV_FILE_KEYS) {
    const value = fileEnv[key];
    if (value !== undefined) picked[key] = value;
  }
  return { ...base, ...picked };
}

/** `.env.local` for local worker spawns (Next dev does not load it into process.env). */
export function readDotEnvFile(root: string, env: Env): Record<string, string> {
  const name = env.KANCODE_ENV_FILE?.trim() || '.env.local';
  const path = join(root, name);
  if (!existsSync(path)) return {};
  const out: Record<string, string> = {};
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

async function runCloudRunJob(
  runId: string,
  secret: string
): Promise<string | null> {
  client ??= new JobsClient();
  const [operation] = await client.runJob({
    name: `projects/${PROJECT}/locations/${REGION}/jobs/${JOB}`,
    overrides: {
      containerOverrides: [
        {
          env: [
            { name: 'RUN_ID', value: runId },
            { name: RUNNER_SECRET_ENV, value: secret },
          ],
        },
      ],
    },
  });
  const metadata = operation.metadata as { name?: string } | undefined;
  return metadata?.name ?? null;
}

/**
 * Starts one execution of the runner job for a run. Returns as soon as
 * Cloud Run accepts it; the runner reports progress through Firestore.
 */
export async function startRunnerJob(
  runId: string,
  secret: string
): Promise<string | null> {
  const env = runnerDeploymentEnv(process.env);
  return createRunnerStarter(env)(runId, secret);
}

/** Injectable starter for cloud Run vs a local worker process. */
export function createRunnerStarter(
  env: Env,
  deps: RunnerStarterDeps = {}
): StartRunnerJob {
  const spawnFn = deps.spawn ?? spawn;
  const cloudFn = deps.runCloudJob ?? runCloudRunJob;
  if (deploymentRunnerExecutor(env) === 'local') {
    return (runId, secret) => startLocalRunnerJob(runId, secret, env, spawnFn);
  }
  return cloudFn;
}

/** Where a local run's stdout and stderr go. Pure. */
export function runnerLogPath(env: Env, runId: string): string {
  const dir =
    env.KANCODE_RUNNER_LOG_DIR?.trim() || join(tmpdir(), 'kancode-logs');
  return join(dir, `${runId.replace(/[^\w-]/g, '_')}.log`);
}

/** Opens the run's log file; null (output discarded) if that fails. */
function openRunnerLog(env: Env, runId: string): number | null {
  const file = runnerLogPath(env, runId);
  try {
    mkdirSync(join(file, '..'), { recursive: true });
    return openSync(file, 'a');
  } catch {
    return null;
  }
}

/**
 * The GitHub App key stays with the web app: the runner gets scoped tokens
 * from it. Empty values also win over `--env-file`, which never overrides
 * a variable that is already set.
 */
export const WITHHELD_FROM_RUNNER = [
  'GITHUB_APP_ID',
  'GITHUB_APP_PRIVATE_KEY',
  'GITHUB_WEBHOOK_SECRET',
] as const;

function startLocalRunnerJob(
  runId: string,
  secret: string,
  env: Env,
  spawnFn: SpawnRunner
): Promise<string | null> {
  const merged = runnerDeploymentEnv(env);
  const root = repoRoot(merged);
  const llm = resolveLlmConfig(merged);
  const childEnv: NodeJS.ProcessEnv = {
    ...process.env,
    ...merged,
    RUN_ID: runId,
    [RUNNER_SECRET_ENV]: secret,
    ...llmEnvOverrides(llm, merged),
  };
  for (const name of WITHHELD_FROM_RUNNER) childEnv[name] = '';
  const nodeArgs = ['worker/src/index.ts'];
  const envFile = merged.KANCODE_ENV_FILE?.trim() || '.env.local';
  nodeArgs.unshift('--env-file', envFile);

  const logFd = openRunnerLog(merged, runId);
  const options: SpawnOptions = {
    cwd: root,
    env: childEnv,
    detached: true,
    stdio: logFd === null ? 'ignore' : ['ignore', logFd, logFd],
  };
  // The child keeps its own copy of the descriptor.
  const closeLog = () => {
    if (logFd !== null) closeSync(logFd);
  };

  return new Promise((resolve, reject) => {
    let child: ChildProcess;
    try {
      child = spawnFn(process.execPath, nodeArgs, options);
    } catch (error) {
      closeLog();
      reject(error);
      return;
    }
    closeLog();
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      const pid = child.pid;
      if (pid == null) {
        reject(new Error('Paikallinen runner ei saanut prosessitunnusta.'));
        return;
      }
      resolve(`local:${pid}`);
    });
  });
}
