import {
  isPullFollowUp,
  type Project,
  type Run,
  type Ticket,
} from '../../shared/types.ts';

/** A reference repo cloned next to the working tree. */
export interface ReferenceClone {
  repoFullName: string;
  path: string;
}

/** Tells the agent where the reference repos are and that they are read-only. Pure. */
export function referencesSection(
  references: readonly ReferenceClone[],
  mainRepo: string
): string | null {
  if (references.length === 0) return null;
  return `The ticket points to other repositories as references, for example to follow how something is done there. They are cloned read-only (latest default branch, shallow):\n${references.map(r => `- ${r.repoFullName}: ${r.path}`).join('\n')}\nRead them with the Read, Glob and Grep tools for examples, but never edit, commit or run anything in them. Make every change in ${mainRepo} only (your working directory).`;
}

/** The first prompt for the implementing agent. Pure. */
export function ticketPrompt(input: {
  ticket: Ticket;
  project: Project;
  run: Pick<Run, 'kind' | 'context'>;
  setupLog: string;
  images: string[];
  priorWork: string | null;
  /** The plan this run's own risk assessment made, when it made one. */
  plan?: string | null;
  references?: readonly ReferenceClone[];
}): string {
  const { ticket, project, run, setupLog, images, priorWork } = input;
  const parts = [
    `# Ticket: ${ticket.title}`,
    ticket.description || '(no description)',
    `Repository: ${project.repoFullName} (base branch ${project.defaultBranch}). You are on branch ${ticket.branch}.`,
  ];
  if (images.length > 0) {
    parts.push(
      `The user attached ${images.length} file(s) to the ticket: screenshots or mockups, and documents such as specs, PDFs or logs. Open each one with the Read tool before planning:\n${images.map(p => `- ${p}`).join('\n')}`
    );
  }
  const references = referencesSection(
    input.references ?? [],
    project.repoFullName
  );
  if (references) parts.push(references);
  if (project.testCommands.length > 0) {
    parts.push(
      `These commands must pass before the PR is opened (Kancode runs them after you finish):\n${project.testCommands.map(c => `- \`${c}\``).join('\n')}`
    );
  }
  if (project.mcpServerNames?.length) {
    parts.push(
      `The project gives you these MCP servers; use their tools (mcp__<server>__…) where they help: ${project.mcpServerNames.join(', ')}.`
    );
  }
  if (setupLog) parts.push(`Setup output (tail):\n\`\`\`\n${setupLog}\n\`\`\``);
  if (!isPullFollowUp(run.kind) && priorWork) parts.push(priorWork);
  if (input.plan) {
    parts.push(
      `You assessed this ticket above, and its risk is within what the owner allows. Now implement it following your plan:\n\n${input.plan}`
    );
  } else if (run.kind === 'implement' && run.context) {
    parts.push(
      `The owner reviewed your earlier risk assessment and approved it. Implement the ticket following the approved plan:\n\n${run.context}`
    );
  }
  if (run.kind === 'fix_ci') {
    parts.push(
      `The pull request for this ticket is open and CI FAILED. Your job now is to make CI pass. The branch already contains the earlier implementation. Failure report:\n\n${run.context}`
    );
  } else if (run.kind === 'address_review') {
    parts.push(
      `The pull request for this ticket is open, and a person reviewed it on GitHub. Your job now is to address their feedback: make the changes they ask for, or, where you disagree or a request is unclear, leave the code as it is and explain why in your final message. The branch already contains the earlier implementation. Their feedback:\n\n${run.context}\n\nFinish with a short message for the reviewer, in the language of their feedback, saying what you changed.`
    );
  } else if (run.kind === 'resolve_conflicts') {
    parts.push(
      `The pull request for this ticket is open, but the base branch has moved on and the PR could not be merged. Kancode has merged origin/${project.defaultBranch} into the ticket branch. ${run.context}\n\nKeep the intent of both sides: the base branch's new changes and this ticket's work. Remove every conflict marker, then run the project's checks and fix anything the merge broke. Do not commit; Kancode commits the merge. Finish with a short note on how you resolved the conflicts.`
    );
  } else if (run.kind === 'resume') {
    parts.push(
      `You asked the user a question earlier and they answered. The branch contains your work so far. Conversation on the ticket:\n\n${run.context}\n\nContinue the implementation.`
    );
  }
  return parts.join('\n\n');
}

export function fixChecksPrompt(failures: string[]): string {
  return `The required checks failed. Fix the code so they pass, then finish with the PR description again.\n\n${failures.join('\n\n')}`;
}

export function fixReviewPrompt(reviewText: string): string {
  return `A code reviewer found problems that must be fixed before merge. Fix every blocker and major finding (and minor ones if trivial), keep the change focused, then finish with the full PR description again.\n\n${reviewText}`;
}

/** The commit message for the agent's finished work. */
export function commitMessage(
  ticket: Pick<Ticket, 'id' | 'title'>,
  kind: Run['kind']
): string {
  const prefix: Partial<Record<Run['kind'], string>> = {
    fix_ci: 'Fix CI: ',
    address_review: 'Address review: ',
    resolve_conflicts: 'Merge base branch: ',
  };
  const title = `${prefix[kind] ?? ''}${ticket.title}`;
  return `${title}\n\nKancode ticket ${ticket.id}`;
}

/** What the merge left for the agent, for a resolve_conflicts run. Pure. */
export function conflictContext(conflicts: string[]): string {
  if (conflicts.length === 0) {
    return 'The merge was clean, but the combined code may still be broken.';
  }
  return `These files have conflicts to resolve:\n${conflicts.map(f => `- \`${f}\``).join('\n')}`;
}
