import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { ChildProcess } from 'node:child_process';
import {
  createRunnerStarter,
  runnerLogPath,
  WITHHELD_FROM_RUNNER,
} from './jobs.ts';
import { RUNNER_SECRET_ENV } from './runnerAuth.ts';

function fakeChild(pid: number): ChildProcess {
  const handlers: Record<string, Array<() => void>> = {};
  return {
    pid,
    unref: () => undefined,
    once(event: string, fn: () => void) {
      handlers[event] ??= [];
      handlers[event].push(fn);
      if (event === 'spawn') {
        queueMicrotask(() => fn());
      }
    },
  } as unknown as ChildProcess;
}

describe('createRunnerStarter', () => {
  test('cloud_run uses Cloud Run job', async () => {
    const starter = createRunnerStarter(
      {},
      {
        runCloudJob: async (runId, secret) => `cloud:${runId}:${secret}`,
      }
    );
    assert.equal(await starter('run-abc', 's3cret'), 'cloud:run-abc:s3cret');
  });

  test('local spawns worker and returns local pid', async () => {
    let spawnedCwd = '';
    let spawnedArgs: string[] = [];
    let spawnedEnv: Record<string, string | undefined> = {};
    const starter = createRunnerStarter(
      {
        KANCODE_RUNNER_EXECUTOR: 'local',
        KANCODE_REPO_ROOT: '/repo',
        KANCODE_LLM_PROVIDER: 'ollama',
      },
      {
        spawn: (_command, args, options) => {
          spawnedArgs = args;
          spawnedCwd = String(options.cwd ?? '');
          spawnedEnv = options.env ?? {};
          return fakeChild(4242);
        },
      }
    );
    assert.equal(await starter('run-1', 's3cret'), 'local:4242');
    assert.equal(spawnedEnv.RUN_ID, 'run-1');
    assert.equal(spawnedEnv[RUNNER_SECRET_ENV], 's3cret');
    // Empty, so `--env-file` cannot bring the App key back.
    for (const name of WITHHELD_FROM_RUNNER) {
      assert.equal(spawnedEnv[name], '');
    }
    assert.equal(spawnedCwd, '/repo');
    assert.ok(spawnedArgs.includes('worker/src/index.ts'));
    assert.equal(spawnedArgs.at(-1), 'worker/src/index.ts');
  });
});

test('runnerLogPath keeps run ids inside the log dir', () => {
  assert.equal(
    runnerLogPath({ KANCODE_RUNNER_LOG_DIR: '/logs' }, 'abc-123'),
    '/logs/abc-123.log'
  );
  assert.equal(
    runnerLogPath({ KANCODE_RUNNER_LOG_DIR: '/logs' }, '../x'),
    '/logs/___x.log'
  );
});
