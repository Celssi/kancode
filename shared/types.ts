/**
 * Data model shared by the web app and the runner. Erasable TypeScript only
 * (no enums), so the runner can execute it with Node's type stripping.
 */

export const TICKET_STATUSES = [
  'backlog',
  'todo',
  'in_progress',
  'needs_input',
  'review',
  'done',
  'failed',
] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export type MergePolicy = 'auto' | 'manual';

export interface Project {
  id: string;
  name: string;
  /** "owner/repo" */
  repoFullName: string;
  installationId: number;
  defaultBranch: string;
  /** Shell commands run once after cloning (e.g. "npm ci"). */
  setupCommands: string[];
  /** Shell commands that must pass before a PR is opened. */
  testCommands: string[];
  mergePolicy: MergePolicy;
  /** Extra instructions for the agent in this repo. */
  agentNotes: string;
  /** Model for the agent; null or missing = the runner's default. */
  agentModel?: string | null;
  /** Spending limit for one run, reviews included; null = default. */
  maxRunBudgetUsd?: number | null;
  /** Turn limit for one agent conversation; null = default. */
  maxTurns?: number | null;
  createdAt: number;
}

/** Models offered in the project settings. */
export const AGENT_MODELS = [
  { id: 'claude-opus-5-5', label: 'Opus 5.5' },
  { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5' },
  { id: 'claude-haiku-5-5', label: 'Haiku 5.5' },
] as const;

export type Priority = 'low' | 'normal' | 'high';

export type CiState = 'none' | 'pending' | 'success' | 'failure';

export interface TicketAttachment {
  id: string;
  name: string;
  contentType: string;
  size: number;
  /** Object path in the attachments bucket. */
  path: string;
  createdAt: number;
}

export const ATTACHMENT_BUCKET = 'kancode-attachments';
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const ATTACHMENT_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
];

export type ReviewSeverity = 'blocker' | 'major' | 'minor' | 'nit';

export interface ReviewFinding {
  severity: ReviewSeverity;
  file: string | null;
  line: number | null;
  issue: string;
  suggestion: string | null;
}

export interface TicketReview {
  verdict: 'approved' | 'changes_requested';
  summary: string;
  findings: ReviewFinding[];
  /** Review rounds run in the last agent run (1 = no fixes were needed). */
  rounds: number;
  /** True when blocker/major findings remain: auto-merge is held back. */
  blocking: boolean;
  reviewedSha: string;
  createdAt: number;
}

/** Findings that stop an automatic merge. */
export function blockingFindings(findings: ReviewFinding[]): ReviewFinding[] {
  return findings.filter(
    f => f.severity === 'blocker' || f.severity === 'major'
  );
}

/** Max review → fix rounds before the PR is opened anyway (without auto-merge). */
export const MAX_REVIEW_FIX_ROUNDS = 2;

export interface Ticket {
  id: string;
  projectId: string;
  title: string;
  description: string;
  status: TicketStatus;
  /** Sort key inside a column. */
  order: number;
  priority: Priority;
  branch: string | null;
  prUrl: string | null;
  prNumber: number | null;
  ciState: CiState;
  /** Runs started for this ticket, fix-CI runs included. */
  attempts: number;
  currentRunId: string | null;
  /** Images attached by the user (screenshots, mockups). */
  attachments?: TicketAttachment[];
  /** The latest automated code review of the PR. */
  review?: TicketReview | null;
  createdAt: number;
  updatedAt: number;
}

/** A new ticket's document, before it gets an id. */
export function newTicket(
  input: Pick<
    Ticket,
    'projectId' | 'title' | 'description' | 'priority' | 'status'
  >,
  now: number
): Omit<Ticket, 'id'> {
  return {
    ...input,
    order: now,
    branch: null,
    prUrl: null,
    prNumber: null,
    ciState: 'none',
    attempts: 0,
    currentRunId: null,
    createdAt: now,
    updatedAt: now,
  };
}

/** A part of a ticket proposed by "split", not saved yet. */
export interface TicketDraft {
  title: string;
  description: string;
  priority: Priority;
}

export type CommentAuthor = 'user' | 'agent' | 'system';

export interface TicketComment {
  id: string;
  author: CommentAuthor;
  body: string;
  createdAt: number;
}

export type RunKind =
  'implement' | 'fix_ci' | 'resume' | 'address_review' | 'resolve_conflicts';

/**
 * Runs that work on an open PR after it was published: they keep its
 * description and report what they did as a comment.
 */
export function isPullFollowUp(kind: RunKind): boolean {
  return (
    kind === 'fix_ci' ||
    kind === 'address_review' ||
    kind === 'resolve_conflicts'
  );
}
export type RunStatus =
  'queued' | 'running' | 'succeeded' | 'needs_input' | 'failed';
export type RunPhase =
  | 'starting'
  | 'cloning'
  | 'setup'
  | 'planning'
  | 'implementing'
  | 'verifying'
  | 'reviewing'
  | 'pushing'
  | 'done';

export interface Run {
  id: string;
  ticketId: string;
  projectId: string;
  kind: RunKind;
  /** The ticket's priority when the run was queued (orders the queue). */
  priority?: Priority;
  status: RunStatus;
  phase: RunPhase;
  /** Extra context for follow-up runs (CI report, answer, review comments). */
  context: string;
  costUsd: number;
  turns: number;
  summary: string;
  error: string | null;
  executionName: string | null;
  startedAt: number;
  finishedAt: number | null;
}

export type RunEventType = 'text' | 'tool' | 'result' | 'status' | 'error';

export interface RunEvent {
  id: string;
  ts: number;
  type: RunEventType;
  text: string;
}

/** Max agent runs (first run + CI fixes) per ticket before it is failed. */
export const MAX_ATTEMPTS = 4;
/** Max runs executing at the same time. */
export const MAX_CONCURRENT_RUNS = 2;
/** A running run with no heartbeat for this long is dead. */
export const STALE_RUN_MS = 75 * 60 * 1000;

/** Queued runs always block the ticket. Running runs block until the heartbeat goes stale. */
export function runStillActive(
  run: {
    status?: string;
    heartbeatAt?: number | null;
    startedAt?: number | null;
  },
  now: number
): boolean {
  if (run.status === 'queued') return true;
  if (run.status !== 'running') return false;
  const heartbeat = run.heartbeatAt ?? run.startedAt ?? 0;
  return now - heartbeat <= STALE_RUN_MS;
}

export function branchName(ticket: Pick<Ticket, 'id' | 'title'>): string {
  const slug = ticket.title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  return `kancode/${ticket.id.slice(0, 8)}${slug ? `-${slug}` : ''}`;
}

/** `settings/app`: settings for the whole installation. */
export interface AppSettings {
  /** No new runs start once this month's runs have cost this much. */
  monthlyBudgetUsd: number | null;
  /** Set by dispatch: the monthly budget is used and runs are waiting. */
  budgetReached?: boolean;
}

export const APP_SETTINGS_PATH = 'settings/app';
