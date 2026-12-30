/**
 * Data model shared by the web app and the runner. Erasable TypeScript only
 * (no enums), so the runner can execute it with Node's type stripping.
 */

export const LLM_PROVIDERS = ['gemini', 'ollama'] as const;
export type LlmProvider = (typeof LLM_PROVIDERS)[number];

export const TICKET_STATUSES = [
  'backlog',
  'todo',
  'in_progress',
  'needs_input',
  'needs_approval',
  'review',
  'done',
  'failed',
] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export type MergePolicy = 'auto' | 'manual';

export const RISK_LEVELS = ['low', 'medium', 'high', 'critical'] as const;
export type RiskLevel = (typeof RISK_LEVELS)[number];

export const RISK_LABEL: Record<RiskLevel, string> = {
  low: 'Matala',
  medium: 'Kohtalainen',
  high: 'Korkea',
  critical: 'Kriittinen',
};
/** Approval is asked from this level up; 'off' skips the assessment. */
export type RiskThreshold = RiskLevel | 'off';
export const DEFAULT_RISK_THRESHOLD: RiskThreshold = 'high';

/** The agent's assessment of a ticket before it writes any code. */
export interface RiskAssessment {
  level: RiskLevel;
  summary: string;
  /** What makes the change risky (or not), one point each. */
  factors: string[];
  /** The implementation plan, in markdown. */
  plan: string;
}

export interface TicketRisk extends RiskAssessment {
  assessedAt: number;
  runId: string;
  /** The owner's answer when approval was needed; null otherwise. */
  decision: 'approved' | 'rejected' | null;
  decidedAt: number | null;
}

/** Whether a risk level needs the owner's approval under a threshold. Pure. */
export function needsApproval(level: RiskLevel, threshold: RiskThreshold | null | undefined): boolean {
  const limit = threshold ?? DEFAULT_RISK_THRESHOLD;
  if (limit === 'off') return false;
  return RISK_LEVELS.indexOf(level) >= RISK_LEVELS.indexOf(limit);
}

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
  /** Spending limit for one run, reviews included; null = default. */
  maxRunBudgetUsd?: number | null;
  /** Turn limit for one agent conversation; null = default. */
  maxTurns?: number | null;
  /** Approval is asked from this risk level up; missing = 'high'. */
  riskThreshold?: RiskThreshold;
  /** Names of the agent's MCP servers; their config is server-only. */
  mcpServerNames?: string[];
  createdAt: number;
}

/** Cloud (Gemini) models offered in the settings. */
export const AGENT_MODELS = [
  { id: 'gemini-4-argon', label: 'Gemini 4 Argon' },
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash' },
  { id: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash' },
] as const;

export type Priority = 'low' | 'normal' | 'high';

export type CiState = 'none' | 'pending' | 'success' | 'failure';

export type DeployState = 'pending' | 'success' | 'failure';

/**
 * The deploy of a merged ticket: the checks on its merge commit in the
 * default branch (e.g. Cloud Build, which deploys as its last step).
 */
export interface TicketDeploy {
  state: DeployState;
  /** The merge commit on the default branch. */
  sha: string;
  mergedAt: number;
  /** When the checks finished; null while pending. */
  finishedAt: number | null;
}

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
  return findings.filter((f) => f.severity === 'blocker' || f.severity === 'major');
}

/** One added skip or suppression a fix_ci run introduced. */
export interface TestGateSkip {
  path: string;
  /** The added line, trimmed. */
  line: string;
}

/**
 * A fix_ci run changed existing tests, agent instructions, CI or
 * lint/format/typecheck config, or added skips or suppressions.
 * Auto-merge stays held until a person merges the PR.
 */
export interface TestGateHold {
  /** Finnish explanation, including the files and skips. */
  reason: string;
  /**
   * Gated files the run modified or deleted, and instruction / CI /
   * lint-config files it added or renamed. Stored as path strings so an
   * older hold without the newer groups still works.
   */
  files: string[];
  /** Skip or suppression lines the run added. */
  skips: TestGateSkip[];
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
  /** Automatic re-queues after transient Ollama errors (reset on manual restart). */
  ollamaAutoRetries?: number;
  currentRunId: string | null;
  /** Images attached by the user (screenshots, mockups). */
  attachments?: TicketAttachment[];
  /** The latest automated code review of the PR. */
  review?: TicketReview | null;
  /**
   * Set when a fix_ci run weakened tests, agent instructions, CI config
   * or lint/typecheck config. Auto-merge is held even when CI is green
   * and the review approved. A later clean fix_ci must not clear this.
   */
  testGateHold?: TestGateHold | null;
  /** The risk assessment made before the implementation. */
  risk?: TicketRisk | null;
  /** Tickets in the same project that must be done before this one starts. */
  blockedBy?: string[];
  /** Set on parts created by “split”; the original ticket they came from. */
  splitFromTicketId?: string;
  /** Set on the parent when split; ids of the created parts in run order. */
  splitIntoTicketIds?: string[];
  /** One git branch for every part of a split chain (parent ticket id + title). */
  splitSharedBranch?: string | null;
  /**
   * The local machine (`runners/{id}`) that last claimed a run of this
   * ticket. On a split parent it pins the parts to that machine.
   */
  localRunnerId?: string | null;
  /**
   * Where this ticket's runs go, overriding the board's Lokaali / Pilvi
   * toggle. Null or missing: follow the toggle. Split parts inherit it.
   */
  runnerTarget?: 'cloud_run' | 'local' | null;
  /** Agent-proposed parts while risk approval is pending; cleared when split applies. */
  splitProposal?: TicketDraft[] | null;
  /** Other connected repos the agent may read as examples. `owner/repo`. */
  referenceRepos?: string[];
  /** Set when the PR is merged; tracks the deploy of the merge commit. */
  deploy?: TicketDeploy | null;
  createdAt: number;
  updatedAt: number;
}

/** A new ticket's document, before it gets an id. */
export function newTicket(
  input: Pick<Ticket, 'projectId' | 'title' | 'description' | 'priority' | 'status'> & { referenceRepos?: string[] },
  now: number,
): Omit<Ticket, 'id'> {
  const { referenceRepos, ...rest } = input;
  return {
    ...rest,
    ...(referenceRepos?.length ? { referenceRepos } : {}),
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

export type RunKind = 'implement' | 'fix_ci' | 'resume' | 'address_review' | 'resolve_conflicts';

/**
 * Runs that work on an open PR after it was published: they keep its
 * description and report what they did as a comment.
 */
export function isPullFollowUp(kind: RunKind): boolean {
  return kind === 'fix_ci' || kind === 'address_review' || kind === 'resolve_conflicts';
}
export type RunStatus = 'queued' | 'running' | 'succeeded' | 'needs_input' | 'needs_approval' | 'failed';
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

/** What the runner is doing inside a phase (shown live in the UI). */
export type RunActivity = 'risk_assessment';

export interface Run {
  id: string;
  ticketId: string;
  projectId: string;
  kind: RunKind;
  /** The ticket's priority when the run was queued (orders the queue). */
  priority?: Priority;
  /** The owner approved the risk assessment: implement without a new one. */
  riskApproved?: boolean;
  status: RunStatus;
  phase: RunPhase;
  /** Sub-step while phase is running (e.g. risk assessment before edits). */
  activity?: RunActivity | null;
  /** Extra context for follow-up runs (CI report, answer, review comments). */
  context: string;
  costUsd: number;
  turns: number;
  /** Cumulative input-side tokens (incl. cache reads/writes when reported). */
  inputTokens?: number;
  /** Cumulative output tokens when the SDK reports modelUsage. */
  outputTokens?: number;
  summary: string;
  error: string | null;
  executionName: string | null;
  /** Set at enqueue; only that deployment's dispatcher may claim the run. */
  runnerExecutor?: 'cloud_run' | 'local';
  /** The local machine that claimed the run (`runners/{id}`). */
  runnerId?: string | null;
  /** The ticket chose the target: the toggle does not move this run. */
  targetFromTicket?: boolean;
  /**
   * Legacy field: new runs store the hash in `runs/{id}/private/auth`.
   * Kept optional so in-flight runs from before the move still authenticate.
   */
  runnerSecretHash?: string | null;
  startedAt: number;
  finishedAt: number | null;
  /** Last push of live cost/token totals (dashboard). */
  metricsUpdatedAt?: number | null;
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
/**
 * A running run with no heartbeat for this long is dead. The runner beats
 * every minute (worker/src/ownership.ts `heartbeatIntervalMs`).
 */
export const STALE_RUN_MS = 10 * 60 * 1000;

/** Queued runs always block the ticket. Running runs block until the heartbeat goes stale. */
export function runStillActive(
  run: {
    status?: string;
    heartbeatAt?: number | null;
    startedAt?: number | null;
  },
  now: number,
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
  /** Where new and queued runs go (Lokaali / Pilvi); missing = cloud. */
  runnerTarget?: 'cloud_run' | 'local';
  /** Gemini model for cloud runs; null = Argon. */
  cloudModel?: string | null;
  /** Ollama model for local runs; null = the runner's OLLAMA_MODEL. */
  localModel?: string | null;
}

export const APP_SETTINGS_PATH = 'settings/app';

/** `runners/{runnerId}`: each local dispatcher's heartbeat, once a minute. */
export interface LocalRunnerStatus {
  /** KANCODE_RUNNER_ID, or the machine's host name. */
  runnerId: string;
  heartbeatAt: number;
  /**
   * Why this machine cannot run agents (Ollama down, model missing). While
   * set, it claims nothing, so a broken machine does not fail the queue.
   */
  problems?: string[];
  /** The runner's OLLAMA_MODEL: what an empty local model setting means. */
  defaultModel: string | null;
  /** Models installed in the local Ollama. */
  models: string[];
  /** How many runs this machine takes at once; absent from old runners. */
  maxRuns?: number;
}

export const RUNNERS_COLLECTION = 'runners';
