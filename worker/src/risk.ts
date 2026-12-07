import {
  DEFAULT_RISK_THRESHOLD,
  type Project,
  type Run,
  type Ticket,
} from '../../shared/types.ts';
import { referencesSection, type ReferenceClone } from './prompt.ts';

/**
 * Whether this run starts with a risk assessment: a fresh implementation,
 * or a resume of one whose assessment was interrupted by a question —
 * never once the owner has approved it, and never when the project has
 * assessment turned off. Pure.
 */
export function shouldAssess(
  run: Pick<Run, 'kind' | 'riskApproved'>,
  project: Pick<Project, 'riskThreshold'>,
  ticket: Pick<Ticket, 'risk'>
): boolean {
  if ((project.riskThreshold ?? DEFAULT_RISK_THRESHOLD) === 'off') return false;
  if (run.riskApproved) return false;
  if (run.kind === 'implement') return true;
  return run.kind === 'resume' && !ticket.risk;
}

/** The first prompt of an assessed run: study, plan and rate the risk. Pure. */
export function riskPrompt(input: {
  ticket: Pick<Ticket, 'title' | 'description' | 'branch'>;
  project: Pick<Project, 'repoFullName' | 'defaultBranch'>;
  context: string;
  images: string[];
  references?: readonly ReferenceClone[];
}): string {
  const { ticket, project, context, images } = input;
  const parts = [
    `# Ticket: ${ticket.title}`,
    ticket.description || '(no description)',
    `Repository: ${project.repoFullName} (base branch ${project.defaultBranch}). You are on branch ${ticket.branch}.`,
  ];
  if (images.length > 0) {
    parts.push(
      `The user attached file(s) to the ticket (images and documents such as PDFs or logs). Open them with the Read tool:\n${images.map(p => `- ${p}`).join('\n')}`
    );
  }
  const references = referencesSection(
    input.references ?? [],
    project.repoFullName
  );
  if (references) parts.push(references);
  if (context) parts.push(`Conversation on the ticket:\n\n${context}`);
  parts.push(`Before anything is changed, assess this ticket. Do NOT edit any files yet: read the code, work out how you would implement the ticket, and judge the risk of making that change.

Risk is about what could go wrong in production or be hard to undo, not about how much work it is:
- low: local, easily reversed changes (copy, styling, isolated components, tests, docs).
- medium: changes to shared logic or several modules, with good test coverage.
- high: data model or migrations, authentication and permissions, payments or money, public APIs others depend on, deleting or rewriting data, CI/CD or infrastructure, security-sensitive input handling, or wide refactors with weak tests.
- critical: anything that can lose or leak data, break production for every user, or cannot be rolled back.

Then call the kancode submit_risk tool once, in the language of the ticket: the level, a two-sentence summary, the factors that decided it (one per item), and your implementation plan as a short markdown list. Stop after submitting; you will be told whether to implement.`);
  return parts.join('\n\n');
}
