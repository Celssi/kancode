import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { ChildProcess } from 'node:child_process';
import { createRunnerStarter, runnerLogPath } from './jobs.ts';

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
        runCloudJob: async runId => `cloud:${runId}`,
      }
    );
    assert.equal(await starter('run-abc'), 'cloud:run-abc');
  });

  test('local spawns worker and returns local pid', async () => {
    let spawnedCwd = '';
    let spawnedArgs: string[] = [];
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
          return fakeChild(4242);
        },
      }
    );
    assert.equal(await starter('run-1'), 'local:4242');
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
