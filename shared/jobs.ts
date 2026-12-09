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

const PROJECT = process.env.RUNNER_PROJECT_ID || 'celssi';
const REGION = process.env.RUNNER_REGION || 'europe-north1';
const JOB = process.env.RUNNER_JOB || 'kancode-runner';

let client: JobsClient | null = null;

export type StartRunnerJob = (runId: string) => Promise<string | null>;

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

async function runCloudRunJob(runId: string): Promise<string | null> {
  client ??= new JobsClient();
  const [operation] = await client.runJob({
    name: `projects/${PROJECT}/locations/${REGION}/jobs/${JOB}`,
    overrides: {
      containerOverrides: [{ env: [{ name: 'RUN_ID', value: runId }] }],
    },
  });
  const metadata = operation.metadata as { name?: string } | undefined;
  return metadata?.name ?? null;
}

/**
 * Starts one execution of the runner job for a run. Returns as soon as
 * Cloud Run accepts it; the runner reports progress through Firestore.
 */
export async function startRunnerJob(runId: string): Promise<string | null> {
  return createRunnerStarter(process.env)(runId);
}

/** Injectable starter for cloud Run vs a local worker process. */
export function createRunnerStarter(
  env: Env,
  deps: RunnerStarterDeps = {}
): StartRunnerJob {
  const spawnFn = deps.spawn ?? spawn;
  const cloudFn = deps.runCloudJob ?? runCloudRunJob;
  if (deploymentRunnerExecutor(env) === 'local') {
    return runId => startLocalRunnerJob(runId, env, spawnFn);
  }
  return cloudFn;
}

function startLocalRunnerJob(
  runId: string,
  env: Env,
  spawnFn: SpawnRunner
): Promise<string | null> {
  const root = repoRoot(env);
  const llm = resolveLlmConfig(null, env);
  const childEnv: NodeJS.ProcessEnv = {
    ...process.env,
    ...env,
    RUN_ID: runId,
    ...llmEnvOverrides(llm, env),
  };
  const nodeArgs = ['worker/src/index.ts'];
  const envFile = env.KANCODE_ENV_FILE?.trim() || '.env.local';
  nodeArgs.unshift('--env-file', envFile);

  const options: SpawnOptions = {
    cwd: root,
    env: childEnv,
    detached: true,
    stdio: 'ignore',
  };

  return new Promise((resolve, reject) => {
    let child: ChildProcess;
    try {
      child = spawnFn(process.execPath, nodeArgs, options);
    } catch (error) {
      reject(error);
      return;
    }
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
