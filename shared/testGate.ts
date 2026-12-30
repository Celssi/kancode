import type { RunKind, TestGateHold, TestGateSkip } from './types.ts';

/**
 * How many letters or digits a `@ts-expect-error` / `@ts-ignore` comment
 * needs, in at least two words, before it counts as a reason. Shorter notes
 * (`TODO`, `fix`) still stop auto-merge. `@ts-nocheck` always does.
 */
const MIN_TS_REASON_CHARS = 8;

const FILE_LIMIT = 40;
const SKIP_LIMIT = 20;

/** Marks the test-gate section in a PR body so a later edit can replace it. */
export const TEST_GATE_MARKER = '<!-- kancode:test-gate -->';

const TEST_FILE = /(?:^|\/)[^/]+\.(?:test|spec)\.[^/]+$/i;
const TEST_DIR = /(?:^|\/)(?:__tests__|tests|test)\/.+/i;
const TEST_CONFIGS: readonly RegExp[] = [
  /^(?:jest|vitest|playwright|cypress|ava)\.config\.[^/]+$/i,
  /^(?:jest|vitest)\.setup\.[^/]+$/i,
  /^vitest\.workspace\.[^/]+$/i,
  /^karma\.conf\.[^/]+$/i,
  /^wdio\.conf\.[^/]+$/i,
  /^nightwatch\.conf\.[^/]+$/i,
  /^\.mocharc(?:\.[^/]+)?$/i,
  /^mocha\.opts$/i,
  /^cypress\.json$/i,
  /^phpunit\.xml(?:\.dist)?$/i,
  /^pytest\.ini$/i,
  /^conftest\.py$/i,
  /^tox\.ini$/i,
  /^\.rspec$/i,
  /^jasmine\.json$/i,
  /^setupTests\.[^/]+$/i,
  /^tsconfig\.(?:test|spec)\.[^/]+$/i,
];

const INSTRUCTION_BASENAMES: readonly RegExp[] = [
  /^(?:CLAUDE|AGENTS|GEMINI|COPILOT|CODEX)(?:\.[^/]+)?\.md$/i,
  /^\.cursorrules$/i,
  /^\.clinerules$/i,
  /^\.windsurfrules$/i,
  /^copilot-instructions\.md$/i,
];

const INSTRUCTION_DIRS = ['.cursor/rules/', '.github/instructions/'] as const;

const CI_BASENAMES: readonly RegExp[] = [
  /^action\.ya?ml$/i,
  /^cloudbuild(?:\.[^/]+)?\.ya?ml$/i,
  /^\.gitlab-ci\.yml$/i,
  /^Jenkinsfile(?:\.[^/]+)?$/i,
  /^azure-pipelines\.ya?ml$/i,
  /^\.travis\.yml$/i,
  /^bitbucket-pipelines\.yml$/i,
  /^\.drone\.yml$/i,
  /^\.woodpecker\.yml$/i,
  /^\.?appveyor\.ya?ml$/i,
  /^buildkite\.ya?ml$/i,
];

const CI_DIRS = ['.github/workflows/', '.github/actions/', '.circleci/', '.buildkite/', '.woodpecker/'] as const;

const LINT_BASENAMES: readonly RegExp[] = [
  /^eslint\.config\.[^/]+$/i,
  /^\.eslintrc(?:\.[^/]+)?$/i,
  /^\.eslintignore$/i,
  /^\.oxlintrc(?:\.[^/]+)?$/i,
  /^oxlint\.config\.[^/]+$/i,
  /^\.oxfmtrc(?:\.[^/]+)?$/i,
  /^oxfmt\.config\.[^/]+$/i,
  /^biome\.jsonc?$/i,
  /^\.prettierrc(?:\.[^/]+)?$/i,
  /^prettier\.config\.[^/]+$/i,
  /^\.prettierignore$/i,
  /^tsconfig(?:\.[^/]+)?\.json$/i,
  /^jsconfig\.json$/i,
  /^\.nycrc(?:\.[^/]+)?$/i,
  /^nyc\.config\.[^/]+$/i,
  /^\.c8rc(?:\.[^/]+)?$/i,
  /^c8\.config\.[^/]+$/i,
  /^\.coveragerc$/i,
  /^\.?codecov\.ya?ml$/i,
  /^lefthook\.ya?ml$/i,
  /^\.lefthook\.ya?ml$/i,
  /^\.pre-commit-config\.ya?ml$/i,
];

const TEST_SKIP = /\b(?:it|test|describe|context|suite|specify|t)\s*\.\s*(?:skip|only)\b/;
const TEST_X = /\b(?:xdescribe|xit|xtest|xcontext|xspecify)\b/;
const PYTEST_SKIP =
  /(?:@pytest\.mark\.skip(?:if)?\b|\bpytest\s*\.\s*skip(?:if)?\b|\bunittest\s*\.\s*skip(?:If|Unless)?\b)/;
const LINT_DISABLE = /\b(?:eslint|oxlint)-disable\b|\bbiome-ignore\b/;

const HOLD_INTRO =
  'CI-korjausajo muutti testejä, agentin ohjeita, CI-asetuksia tai lint-, muotoilu-, tyyppi- tai kattavuusasetuksia, tai lisäsi ohituksia, joten automaattinen merge on pysäytetty ihmisen tarkistettavaksi. Kaatuvaa CI:tä ei saa korjata heikentämällä, poistamalla tai ohittamalla testejä, muuttamalla agentin ohjeita tai CI-putkea eikä löysäämällä lint-, muotoilu-, tyyppi- tai kattavuustarkistuksia. Tarkista muutokset ja mergeä käsin, jos ne ovat perusteltuja.';

const FILE_SECTION: Record<TestGateFileKind, string> = {
  test: 'Muokatut tai poistetut testitiedostot:',
  instruction: 'Muokatut, poistetut tai lisätyt agentin ohjetiedostot:',
  ci: 'Muokatut, poistetut tai lisätyt CI-asetukset:',
  lint: 'Muokatut, poistetut tai lisätyt lint-, muotoilu-, tyyppi- tai kattavuusasetukset:',
};

const KIND_ORDER: readonly TestGateFileKind[] = ['test', 'instruction', 'ci', 'lint'];

interface DiffEntry {
  status: string;
  path: string;
  previousPath?: string;
}

/** Why a gated path stopped auto-merge. Pure. */
export type TestGateFileKind = 'test' | 'instruction' | 'ci' | 'lint';

/** What one run's diff did to tests, check config and suppressions. Pure. */
export interface TestGateAssessment {
  /** True only for a fix_ci run that touched gated files or added skips. */
  hold: boolean;
  /** Gated files this run touched (renames keep both paths). */
  files: string[];
  skips: TestGateSkip[];
  /** Finnish text for the ticket log and the PR. Empty when nothing is held. */
  reason: string;
}

/** Whether a path is a test file or a project test configuration. Pure. */
export function isTestPath(path: string): boolean {
  const normalized = normalizePath(path);
  if (TEST_FILE.test(normalized) || TEST_DIR.test(normalized)) return true;
  const base = basename(normalized);
  return TEST_CONFIGS.some((pattern) => pattern.test(base));
}

/**
 * Which hold group a path belongs to, or null when the gate ignores it.
 * Instruction, CI and lint/format/typecheck config win over a test-directory
 * match, so a nested `AGENTS.md` or `.eslintrc` is not treated as a test.
 * Pure.
 */
export function gatedPathKind(path: string): TestGateFileKind | null {
  const normalized = normalizePath(path);
  if (isInstructionPath(normalized)) return 'instruction';
  if (isCiConfigPath(normalized)) return 'ci';
  if (isLintConfigPath(normalized)) return 'lint';
  if (isTestPath(normalized)) return 'test';
  return null;
}

/**
 * True when a stored hold should stop auto-merge. An empty object does not.
 * Pure.
 */
export function testGateHoldsMerge(hold: TestGateHold | null | undefined): boolean {
  if (!hold) return false;
  return hold.files.length > 0 || hold.skips.length > 0;
}

/**
 * Reads `git diff --name-status` output, either line-oriented or `-z`.
 * Pure.
 */
export function parseNameStatus(text: string): DiffEntry[] {
  return text.includes('\0') ? parseNameStatusZ(text) : parseNameStatusLines(text);
}

/** Added lines of a unified diff, keyed by the new path. Pure. */
export function addedLinesByFile(patch: string): Map<string, string[]> {
  const map = new Map<string, string[]>();
  let current: string | null = null;
  for (const raw of patch.split('\n')) {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    if (line.startsWith('+++ ')) {
      const path = diffPath(line.slice(4));
      if (path !== undefined) {
        current = path;
        continue;
      }
    }
    if (!current || !line.startsWith('+') || line.startsWith('+++')) continue;
    const list = map.get(current);
    if (list) list.push(line.slice(1));
    else map.set(current, [line.slice(1)]);
  }
  return map;
}

/**
 * Decides whether a run's diff must stop auto-merge. Only `fix_ci` is
 * gated: an implementation or a review reply may change tests and check
 * config. Pure.
 */
export function assessRunDiff(input: { kind: RunKind; nameStatus: string; patch: string }): TestGateAssessment {
  const files = gatedFiles(parseNameStatus(input.nameStatus));
  const skips = collectSkips(addedLinesByFile(input.patch));
  const relevant = files.length > 0 || skips.length > 0;
  const hold = input.kind === 'fix_ci' && relevant;
  return {
    hold,
    files,
    skips,
    reason: hold ? holdReason(files, skips) : '',
  };
}

/**
 * Keeps an earlier hold when this fix_ci run is clean, and unions the file
 * lists when it is not. A clean run must not clear a previous hold. Pure.
 */
export function settleTestGateHold(
  previous: TestGateHold | null | undefined,
  next: TestGateAssessment,
): TestGateHold | null {
  const prior = testGateHoldsMerge(previous) ? previous : null;
  if (!next.hold) return prior ?? null;
  const files = uniqueSorted([...(prior?.files ?? []), ...next.files]);
  const skips = dedupeSkips([...(prior?.skips ?? []), ...next.skips]);
  return {
    files: files.slice(0, FILE_LIMIT),
    skips: skips.slice(0, SKIP_LIMIT),
    reason: holdReason(files, skips),
  };
}

/** One line for the run log, with the touched paths first. Pure. */
export function testGateLogLine(assessment: TestGateAssessment): string {
  const names = uniqueSorted([...assessment.files, ...assessment.skips.map((skip) => skip.path)]);
  const shown = names.slice(0, 12).join(', ');
  const extra = names.length > 12 ? ` (+${names.length - 12})` : '';
  return `CI-korjaus koski ${holdTargets(assessment.files, assessment.skips.length > 0)}, automaattinen merge pysäytetään: ${shown}${extra}`;
}

/** Appends or replaces the test-gate section of a PR body. Pure. */
export function appendTestGateNote(body: string, note: string): string {
  const section = `${TEST_GATE_MARKER}\n### Automaattinen merge pysäytetty\n\n${note.trim()}\n`;
  const start = body.indexOf(TEST_GATE_MARKER);
  if (start === -1) {
    const base = body.trimEnd();
    return base ? `${base}\n\n${section}` : section;
  }
  return `${body.slice(0, start).trimEnd()}\n\n${section}`;
}

/**
 * Keeps a test-gate section when a later run replaces the PR body.
 * Pure.
 */
export function preserveTestGateNote(previous: string, next: string): string {
  const start = previous.indexOf(TEST_GATE_MARKER);
  if (start === -1 || next.includes(TEST_GATE_MARKER)) return next;
  const note = previous.slice(start).trim();
  const base = next.trimEnd();
  return base ? `${base}\n\n${note}\n` : `${note}\n`;
}

function gatedFiles(changes: DiffEntry[]): string[] {
  const files: string[] = [];
  for (const change of changes) {
    const label = gatedTouch(change);
    if (label) files.push(label);
  }
  return uniqueSorted(files);
}

/**
 * A touch that must hold auto-merge. New test files do not; a new
 * instruction, CI or lint-config file can override the root rules, so it
 * does.
 */
function gatedTouch(change: DiffEntry): string | null {
  const code = change.status.slice(0, 1);
  if (code === 'R' || code === 'C') {
    const from = change.previousPath;
    const to = change.path;
    if (!from || !to) return null;
    if (!renameOrCopyHolds(code, from, to)) return null;
    if (from !== to) return `${from} -> ${to}`;
    return from;
  }
  if (code === 'A') return additionHolds(change.path) ? change.path : null;
  if ((code === 'M' || code === 'D' || code === 'T') && gatedPathKind(change.path)) {
    return change.path;
  }
  return null;
}

function additionHolds(path: string): boolean {
  const kind = gatedPathKind(path);
  return kind !== null && kind !== 'test';
}

function renameOrCopyHolds(code: string, from: string, to: string): boolean {
  if (code === 'C') return additionHolds(to);
  const fromKind = gatedPathKind(from);
  if (fromKind !== null) return true;
  return additionHolds(to);
}

function collectSkips(added: Map<string, string[]>): TestGateSkip[] {
  const skips: TestGateSkip[] = [];
  for (const [path, lines] of added) {
    for (const line of lines) {
      if (!isSuppression(line)) continue;
      skips.push({ path, line: line.trim().slice(0, 160) });
    }
  }
  return dedupeSkips(skips);
}

function isSuppression(line: string): boolean {
  const text = line.trim();
  if (!text) return false;
  if (TEST_SKIP.test(text) || TEST_X.test(text) || PYTEST_SKIP.test(text)) {
    return true;
  }
  if (LINT_DISABLE.test(text)) return true;
  return unjustifiedTsDirective(text);
}

function unjustifiedTsDirective(line: string): boolean {
  const match = /@ts-(expect-error|ignore|nocheck)\b(.*)$/u.exec(line);
  if (!match) return false;
  if (match[1] === 'nocheck') return true;
  const rest = (match[2] ?? '')
    .replace(/^\s*:?\s*/u, '')
    .replace(/\*\/\s*$/u, '')
    .trim();
  const words = rest
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0);
  const letters = words.join('');
  return words.length < 2 || letters.length < MIN_TS_REASON_CHARS;
}

function holdReason(files: string[], skips: TestGateSkip[]): string {
  const shownFiles = files.slice(0, FILE_LIMIT);
  const shownSkips = skips.slice(0, SKIP_LIMIT);
  const lines = [HOLD_INTRO];
  for (const kind of KIND_ORDER) {
    const group = shownFiles.filter((file) => kindOfLabel(file) === kind);
    if (group.length === 0) continue;
    lines.push('', FILE_SECTION[kind]);
    for (const file of group) lines.push(`- \`${file}\``);
  }
  if (files.length > shownFiles.length) {
    lines.push(`- ja ${files.length - shownFiles.length} muuta`);
  }
  if (shownSkips.length > 0) {
    lines.push('', 'Lisätyt ohitukset:');
    for (const skip of shownSkips) {
      lines.push(`- \`${skip.path}\`: \`${skip.line}\``);
    }
    if (skips.length > shownSkips.length) {
      lines.push(`- ja ${skips.length - shownSkips.length} muuta`);
    }
  }
  return lines.join('\n');
}

function holdTargets(files: string[], hasSkips: boolean): string {
  const kinds = new Set<TestGateFileKind>();
  for (const file of files) {
    const kind = kindOfLabel(file);
    if (kind) kinds.add(kind);
  }
  const parts: string[] = [];
  if (kinds.has('test')) parts.push('testejä');
  if (kinds.has('instruction')) parts.push('agentin ohjetiedostoja');
  if (kinds.has('ci')) parts.push('CI-asetuksia');
  if (kinds.has('lint')) parts.push('tarkistusasetuksia');
  if (hasSkips) parts.push('ohituksia');
  if (parts.length === 0) return 'tarkistussääntöjä';
  const first = parts[0] ?? 'tarkistussääntöjä';
  const last = parts[parts.length - 1] ?? first;
  if (parts.length === 1) return first;
  if (parts.length === 2) return `${first} ja ${last}`;
  return `${parts.slice(0, -1).join(', ')} ja ${last}`;
}

function kindOfLabel(label: string): TestGateFileKind | null {
  const arrow = ' -> ';
  const at = label.indexOf(arrow);
  if (at === -1) return gatedPathKind(label);
  return gatedPathKind(label.slice(0, at)) ?? gatedPathKind(label.slice(at + arrow.length));
}

function isInstructionPath(path: string): boolean {
  if (INSTRUCTION_DIRS.some((dir) => underDir(path, dir))) return true;
  return INSTRUCTION_BASENAMES.some((pattern) => pattern.test(basename(path)));
}

function isCiConfigPath(path: string): boolean {
  if (CI_DIRS.some((dir) => underDir(path, dir))) return true;
  return CI_BASENAMES.some((pattern) => pattern.test(basename(path)));
}

function isLintConfigPath(path: string): boolean {
  return LINT_BASENAMES.some((pattern) => pattern.test(basename(path)));
}

function underDir(path: string, dir: string): boolean {
  return path.startsWith(dir) || path.includes(`/${dir}`);
}

function normalizePath(path: string): string {
  return path.replaceAll('\\', '/').replace(/^\.\//, '');
}

function basename(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

function parseNameStatusLines(text: string): DiffEntry[] {
  const entries: DiffEntry[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const fields = line.split('\t');
    const status = fields[0] ?? '';
    const code = status.slice(0, 1);
    if (code === 'R' || code === 'C') {
      const previousPath = fields[1];
      const path = fields[2];
      if (previousPath && path) {
        entries.push({
          status,
          path: unquote(path),
          previousPath: unquote(previousPath),
        });
      }
      continue;
    }
    const path = fields[1];
    if (path) entries.push({ status, path: unquote(path) });
  }
  return entries;
}

function parseNameStatusZ(text: string): DiffEntry[] {
  const parts = text.split('\0').filter((part) => part.length > 0);
  const entries: DiffEntry[] = [];
  let index = 0;
  while (index < parts.length) {
    const status = parts[index] ?? '';
    const code = status.slice(0, 1);
    if (code === 'R' || code === 'C') {
      const previousPath = parts[index + 1];
      const path = parts[index + 2];
      if (previousPath && path) {
        entries.push({ status, path, previousPath });
      }
      index += 3;
      continue;
    }
    const path = parts[index + 1];
    if (path) entries.push({ status, path });
    index += 2;
  }
  return entries;
}

/** `+++ b/path` -> path. Undefined when the line is not a git header. */
function diffPath(header: string): string | null | undefined {
  let path = header.trim();
  if (path.startsWith('"') && path.endsWith('"')) path = path.slice(1, -1);
  if (path === '/dev/null') return null;
  if (path.startsWith('b/')) return path.slice(2);
  return undefined;
}

function unquote(path: string): string {
  const trimmed = path.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function uniqueSorted(values: string[]): string[] {
  return [...new Set(values)].toSorted();
}

function dedupeSkips(skips: TestGateSkip[]): TestGateSkip[] {
  const seen = new Set<string>();
  const result: TestGateSkip[] = [];
  for (const skip of skips) {
    const key = `${skip.path}\n${skip.line}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(skip);
  }
  return result;
}
