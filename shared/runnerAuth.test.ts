import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  CI_REQUEST_WINDOW_MS,
  hashRunnerSecret,
  mayGrantTokens,
  mayRequestCi,
  newRunnerSecret,
  REFERENCE_PERMISSIONS,
  REPO_PERMISSIONS,
  RUNNER_SECRET_ENV,
  runnerSecretMatches,
  runnerTokenRequests,
  TOKEN_REFRESH_MARGIN_MS,
  tokenFresh,
} from './runnerAuth.ts';
import { STALE_RUN_MS } from './types.ts';

describe('runner secret', () => {
  test('a new secret matches its own hash only', () => {
    const { secret, hash } = newRunnerSecret();
    assert.equal(hash, hashRunnerSecret(secret));
    assert.ok(runnerSecretMatches(hash, secret));
    assert.ok(!runnerSecretMatches(hash, `${secret}x`));
    assert.ok(!runnerSecretMatches(newRunnerSecret().hash, secret));
  });

  test('missing or malformed values never match', () => {
    const { secret, hash } = newRunnerSecret();
    assert.ok(!runnerSecretMatches(undefined, secret));
    assert.ok(!runnerSecretMatches(null, secret));
    assert.ok(!runnerSecretMatches(hash, ''));
    assert.ok(!runnerSecretMatches('abc', secret));
  });

  test('secrets are unique', () => {
    assert.notEqual(newRunnerSecret().secret, newRunnerSecret().secret);
  });

  test('the env var is named so the agent env drops it', () => {
    assert.match(RUNNER_SECRET_ENV, /SECRET/);
  });
});

describe('mayGrantTokens', () => {
  const now = 1_000_000_000;
  test('only a running run with a live heartbeat', () => {
    const base = { startedAt: now - 1000, finishedAt: null };
    assert.ok(
      mayGrantTokens({ ...base, status: 'running', heartbeatAt: now }, now)
    );
    assert.ok(
      !mayGrantTokens(
        { ...base, status: 'running', heartbeatAt: now - STALE_RUN_MS - 1 },
        now
      )
    );
    for (const status of ['queued', 'succeeded', 'failed'] as const) {
      assert.ok(!mayGrantTokens({ ...base, status, heartbeatAt: now }, now));
    }
  });
});

describe('mayRequestCi', () => {
  const now = 1_000_000_000;
  test('a run that succeeded within the window', () => {
    const run = { status: 'succeeded' as const, startedAt: 0 };
    assert.ok(mayRequestCi({ ...run, finishedAt: now - 1000 }, now));
    assert.ok(
      !mayRequestCi({ ...run, finishedAt: now - CI_REQUEST_WINDOW_MS - 1 }, now)
    );
    assert.ok(!mayRequestCi({ ...run, finishedAt: null }, now));
    assert.ok(
      !mayRequestCi(
        { status: 'running', startedAt: 0, finishedAt: now - 1000 },
        now
      )
    );
  });
});

describe('runnerTokenRequests', () => {
  const own = { repoFullName: 'acme/app', installationId: 1 };
  const projects = [
    own,
    { repoFullName: 'acme/lib', installationId: 1 },
    { repoFullName: 'acme/docs', installationId: 1 },
    { repoFullName: 'other/api', installationId: 2 },
  ];

  test('own repo gets write access, alone', () => {
    const { repo } = runnerTokenRequests(own, [], projects);
    assert.deepEqual(repo, {
      installationId: 1,
      repositories: ['acme/app'],
      permissions: REPO_PERMISSIONS,
    });
    assert.equal(repo.permissions.contents, 'write');
  });

  test('references are read-only and grouped by installation', () => {
    const { references } = runnerTokenRequests(
      own,
      ['ACME/lib', 'other/api', 'acme/docs'],
      projects
    );
    assert.deepEqual(references, [
      {
        installationId: 1,
        repositories: ['acme/lib', 'acme/docs'],
        permissions: REFERENCE_PERMISSIONS,
      },
      {
        installationId: 2,
        repositories: ['other/api'],
        permissions: REFERENCE_PERMISSIONS,
      },
    ]);
    assert.ok(references.every(ref => ref.permissions.contents === 'read'));
  });

  test('unknown repos and the own repo are not references', () => {
    const { references } = runnerTokenRequests(
      own,
      ['acme/app', 'stranger/repo', 'acme/lib', 'acme/lib'],
      projects
    );
    assert.deepEqual(
      references.map(ref => ref.repositories),
      [['acme/lib']]
    );
  });
});

describe('tokenFresh', () => {
  const now = 5_000_000;
  test('needs more than the refresh margin left', () => {
    assert.ok(!tokenFresh(null, now));
    assert.ok(!tokenFresh(undefined, now));
    assert.ok(
      tokenFresh(
        { token: 't', expiresAt: now + TOKEN_REFRESH_MARGIN_MS + 1 },
        now
      )
    );
    assert.ok(
      !tokenFresh({ token: 't', expiresAt: now + TOKEN_REFRESH_MARGIN_MS }, now)
    );
  });
});
