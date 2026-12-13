import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ciActionComment, decideCiAction } from './flow.ts';
import {
  appendTestGateNote,
  assessRunDiff,
  isTestPath,
  preserveTestGateNote,
  settleTestGateHold,
  testGateHoldsMerge,
} from './testGate.ts';
import type { RunKind } from './types.ts';

const autoGreen = {
  state: 'success',
  reviewBlocking: false,
  mergePolicy: 'auto',
  attempts: 1,
} as const;

function patch(path: string, added: string[]): string {
  const lines = added.map(line => `+${line}`).join('\n');
  return `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n${lines}\n`;
}

test('test paths cover test files, directories and configs', () => {
  assert.equal(isTestPath('src/search.test.ts'), true);
  assert.equal(isTestPath('src/Search.Spec.TSX'), true);
  assert.equal(isTestPath('src/__tests__/search.ts'), true);
  assert.equal(isTestPath('tests/search.py'), true);
  assert.equal(isTestPath('src/test/helper.ts'), true);
  assert.equal(isTestPath('jest.config.ts'), true);
  assert.equal(isTestPath('packages/app/vitest.config.mts'), true);
  assert.equal(isTestPath('pytest.ini'), true);
  assert.equal(isTestPath('src/search.ts'), false);
  assert.equal(isTestPath('src/testing/search.ts'), false);
  assert.equal(isTestPath('src/contest/search.ts'), false);
  assert.equal(isTestPath('latest/search.ts'), false);
  assert.equal(isTestPath('package.json'), false);
});

test('fix_ci that edits only production code may auto-merge', () => {
  const gate = assessRunDiff({
    kind: 'fix_ci',
    nameStatus: 'M\tsrc/search.ts\n',
    patch: patch('src/search.ts', ['export const limit = 20;']),
  });
  assert.equal(gate.hold, false);
  assert.deepEqual(gate.files, []);
  assert.equal(gate.reason, '');
  assert.equal(
    decideCiAction({ ...autoGreen, testGateHold: gate.hold }),
    'merge'
  );
});

test('fix_ci that edits an existing test file holds auto-merge and records why', () => {
  const gate = assessRunDiff({
    kind: 'fix_ci',
    nameStatus: 'M\tsrc/search.test.ts\n',
    patch: patch('src/search.test.ts', ["test('finds', () => {});"]),
  });
  assert.equal(gate.hold, true);
  assert.deepEqual(gate.files, ['src/search.test.ts']);
  assert.match(gate.reason, /src\/search\.test\.ts/);
  assert.match(gate.reason, /automaattinen merge on pysäytetty/i);
  assert.equal(
    decideCiAction({ ...autoGreen, testGateHold: gate.hold }),
    'hold_for_review'
  );
  assert.match(
    ciActionComment('hold_for_review', {
      review: null,
      testGateHold: {
        reason: gate.reason,
        files: gate.files,
        skips: gate.skips,
      },
    }),
    /src\/search\.test\.ts/
  );
  assert.doesNotMatch(
    ciActionComment('hold_for_review', {
      review: null,
      testGateHold: {
        reason: gate.reason,
        files: gate.files,
        skips: gate.skips,
      },
    }),
    /katselmoinnissa/
  );
});

test('fix_ci that deletes an existing test file holds auto-merge', () => {
  const gate = assessRunDiff({
    kind: 'fix_ci',
    nameStatus: 'D\ttests/search.test.ts\n',
    patch: '',
  });
  assert.equal(gate.hold, true);
  assert.deepEqual(gate.files, ['tests/search.test.ts']);
  assert.match(gate.reason, /tests\/search\.test\.ts/);
  assert.equal(
    decideCiAction({ ...autoGreen, testGateHold: testGateHoldsMerge(gate) }),
    'hold_for_review'
  );
});

test('a renamed test file and a test config count as existing tests', () => {
  const renamed = assessRunDiff({
    kind: 'fix_ci',
    nameStatus: 'R100\tsrc/old.test.ts\tsrc/new.test.ts\n',
    patch: '',
  });
  assert.equal(renamed.hold, true);
  assert.match(
    renamed.files[0] ?? '',
    /src\/old\.test\.ts -> src\/new\.test\.ts/
  );

  const zipped = assessRunDiff({
    kind: 'fix_ci',
    nameStatus: 'R090\0src/old.test.ts\0src/new.test.ts\0',
    patch: '',
  });
  assert.equal(zipped.hold, true);

  const config = assessRunDiff({
    kind: 'fix_ci',
    nameStatus: 'M\tvitest.config.ts\n',
    patch: '',
  });
  assert.deepEqual(config.files, ['vitest.config.ts']);
});

test('a new test file does not hold unless it adds a skip', () => {
  const added = assessRunDiff({
    kind: 'fix_ci',
    nameStatus: 'A\tsrc/search.test.ts\n',
    patch: patch('src/search.test.ts', ["test('finds', () => {});"]),
  });
  assert.equal(added.hold, false);

  const skipped = assessRunDiff({
    kind: 'fix_ci',
    nameStatus: 'A\tsrc/search.test.ts\n',
    patch: patch('src/search.test.ts', ["it.skip('later', () => {});"]),
  });
  assert.equal(skipped.hold, true);
  assert.deepEqual(skipped.files, []);
  assert.equal(skipped.skips[0]?.path, 'src/search.test.ts');
  assert.match(skipped.reason, /it\.skip/);
});

test('fix_ci skips and unjustified suppressions hold auto-merge', () => {
  const cases: { line: string; holds: boolean }[] = [
    { line: "describe.only('one', () => {});", holds: true },
    { line: 'xdescribe("hidden", () => {});', holds: true },
    { line: 'xit("hidden", () => {});', holds: true },
    { line: '// eslint-disable-next-line no-unused-vars', holds: true },
    { line: '// oxlint-disable-next-line no-unused-vars', holds: true },
    { line: '// @ts-ignore', holds: true },
    { line: '// @ts-expect-error TODO', holds: true },
    { line: '// @ts-nocheck because this file is generated', holds: true },
    {
      line: '// @ts-expect-error: the SDK types lag the runtime',
      holds: false,
    },
    { line: 'export const limit = 20;', holds: false },
  ];
  for (const entry of cases) {
    const gate = assessRunDiff({
      kind: 'fix_ci',
      nameStatus: 'M\tsrc/search.ts\n',
      patch: patch('src/search.ts', [entry.line]),
    });
    assert.equal(gate.hold, entry.holds, entry.line);
  }
});

test('implement and address_review may change tests without this gate', () => {
  const kinds: RunKind[] = ['implement', 'address_review', 'resume'];
  for (const kind of kinds) {
    const gate = assessRunDiff({
      kind,
      nameStatus: 'M\tsrc/search.test.ts\nD\ttests/old.test.ts\n',
      patch: patch('src/search.ts', [
        '// eslint-disable-next-line no-explicit-any',
      ]),
    });
    assert.equal(gate.hold, false, kind);
    assert.ok(gate.files.length > 0);
    assert.equal(
      decideCiAction({ ...autoGreen, testGateHold: gate.hold }),
      'merge'
    );
  }
});

test('a later clean fix_ci keeps an earlier hold', () => {
  const first = assessRunDiff({
    kind: 'fix_ci',
    nameStatus: 'D\tsrc/a.test.ts\n',
    patch: '',
  });
  const stored = settleTestGateHold(null, first);
  assert.ok(stored);
  const clean = assessRunDiff({
    kind: 'fix_ci',
    nameStatus: 'M\tsrc/a.ts\n',
    patch: patch('src/a.ts', ['export const n = 1;']),
  });
  assert.equal(settleTestGateHold(stored, clean), stored);
  const again = assessRunDiff({
    kind: 'fix_ci',
    nameStatus: 'M\tsrc/b.test.ts\n',
    patch: '',
  });
  const merged = settleTestGateHold(stored, again);
  assert.match(merged?.reason ?? '', /src\/a\.test\.ts/);
  assert.match(merged?.reason ?? '', /src\/b\.test\.ts/);
});

test('the PR note lists the hold and survives a later body rewrite', () => {
  const note = 'Muokatut tai poistetut testitiedostot:\n- `src/a.test.ts`';
  const once = appendTestGateNote('Yhteenveto.', note);
  const twice = appendTestGateNote(once, note);
  assert.equal(twice.split('kancode:test-gate').length, 2);
  assert.match(twice, /src\/a\.test\.ts/);
  const rewritten = preserveTestGateNote(twice, 'Uusi yhteenveto.');
  assert.match(rewritten, /^Uusi yhteenveto\./);
  assert.match(rewritten, /src\/a\.test\.ts/);
});
