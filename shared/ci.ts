import { httpStatusOf } from './errors.ts';
import type { Octokit } from '@octokit/rest';
import type { CiState } from './types.ts';

export interface CheckSummary {
  name: string;
  /** queued | in_progress | completed */
  status: string;
  /** success | failure | neutral | cancelled | skipped | timed_out | action_required | stale | null */
  conclusion: string | null;
}

const PASSING = new Set(['success', 'neutral', 'skipped']);

/** Combines check runs and commit statuses into one state. */
export function combineChecks(
  checks: CheckSummary[],
  statuses: { state: string }[]
): CiState {
  if (checks.length === 0 && statuses.length === 0) return 'none';
  const failed =
    checks.some(
      check =>
        check.status === 'completed' && !PASSING.has(check.conclusion ?? '')
    ) || statuses.some(s => s.state === 'failure' || s.state === 'error');
  if (failed) return 'failure';
  const pending =
    checks.some(check => check.status !== 'completed') ||
    statuses.some(s => s.state === 'pending');
  return pending ? 'pending' : 'success';
}

/** The CI state of one commit, read from GitHub. */
export async function ciStateFor(
  octokit: Octokit,
  owner: string,
  repo: string,
  ref: string
): Promise<{ state: CiState; checks: CheckSummary[] }> {
  const [checkRuns, combined] = await Promise.all([
    octokit.paginate(octokit.checks.listForRef, {
      owner,
      repo,
      ref,
      per_page: 100,
    }),
    octokit.repos.getCombinedStatusForRef({ owner, repo, ref }),
  ]);
  const checks: CheckSummary[] = checkRuns.map(run => ({
    name: run.name,
    status: run.status,
    conclusion: run.conclusion ?? null,
  }));
  // Several runs of the same check (re-runs): keep the newest, which GitHub lists first.
  const latest = new Map<string, CheckSummary>();
  for (const check of checks) {
    if (!latest.has(check.name)) latest.set(check.name, check);
  }
  const all = [...latest.values()];
  return {
    state: combineChecks(all, combined.data.statuses),
    checks: all,
  };
}

/** Whether the repository has any GitHub Actions workflow files. */
export async function hasWorkflows(
  octokit: Octokit,
  owner: string,
  repo: string,
  ref: string
): Promise<boolean> {
  try {
    const { data } = await octokit.repos.getContent({
      owner,
      repo,
      ref,
      path: '.github/workflows',
    });
    return Array.isArray(data) && data.some(f => /\.ya?ml$/.test(f.name));
  } catch (error) {
    // No workflows folder. Anything else (auth, rate limit) is a real error:
    // guessing "no CI" here would merge without waiting for checks.
    if (httpStatusOf(error) === 404) return false;
    throw error;
  }
}

/**
 * A readable report of failing checks for the fix-CI agent: check names,
 * their output, and the tail of failing Actions job logs.
 */
export async function failureReport(
  octokit: Octokit,
  owner: string,
  repo: string,
  ref: string
): Promise<string> {
  const runs = await octokit.paginate(octokit.checks.listForRef, {
    owner,
    repo,
    ref,
    per_page: 100,
  });
  const failing = runs.filter(
    run =>
      run.status === 'completed' && !PASSING.has(run.conclusion ?? 'success')
  );
  const describeRun = async (run: (typeof failing)[number]) => {
    let text = `### ${run.name}: ${run.conclusion}\n`;
    if (run.output?.title) text += `${run.output.title}\n`;
    if (run.output?.summary) text += `${run.output.summary.slice(0, 2000)}\n`;
    if (run.output?.text) text += `${run.output.text.slice(0, 2000)}\n`;
    // Check runs created by GitHub Actions share their id with the job id.
    if (run.app?.slug === 'github-actions') {
      try {
        const log = await octokit.actions.downloadJobLogsForWorkflowRun({
          owner,
          repo,
          job_id: run.id,
        });
        const body = typeof log.data === 'string' ? log.data : '';
        const lines = body.split('\n');
        text += '```\n' + lines.slice(-150).join('\n') + '\n```\n';
      } catch {
        // Logs can be unavailable (expired or still uploading).
      }
    }
    return text;
  };
  const [parts, combined] = await Promise.all([
    Promise.all(failing.slice(0, 5).map(describeRun)),
    octokit.repos.getCombinedStatusForRef({ owner, repo, ref }),
  ]);
  for (const status of combined.data.statuses) {
    if (status.state === 'failure' || status.state === 'error') {
      parts.push(
        `### ${status.context}: ${status.state}\n${status.description ?? ''} ${status.target_url ?? ''}`
      );
    }
  }
  return parts.join('\n') || 'CI failed, but no details were available.';
}
