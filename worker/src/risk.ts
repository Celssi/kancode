import { referenceNote, type ReferenceCheckout } from '../../shared/referenceRepos.ts';
import { shouldAssessForTicket } from '../../shared/splitChain.ts';
import type { Project, Run, Ticket } from '../../shared/types.ts';

/**
 * Whether this run starts with a risk assessment: a fresh implementation,
 * or a resume of one whose assessment was interrupted by a question —
 * never once the owner has approved it, and never when the project has
 * assessment turned off. Split chains assess once on the parent. Pure.
 */
export function shouldAssess(
  run: Pick<Run, 'kind' | 'riskApproved'>,
  project: Pick<Project, 'riskThreshold'>,
  ticket: Pick<Ticket, 'risk' | 'splitFromTicketId' | 'blockedBy'>,
  parent?: Pick<Ticket, 'risk'> | null,
): boolean {
  return shouldAssessForTicket(run, project, ticket, parent ?? undefined);
}

/** The first prompt of an assessed run: study, plan and rate the risk. Pure. */
export function riskPrompt(input: {
  ticket: Pick<Ticket, 'title' | 'description' | 'branch'>;
  project: Pick<Project, 'repoFullName' | 'defaultBranch'>;
  context: string;
  images: string[];
  skippedImages?: number;
  references?: readonly ReferenceCheckout[];
  /** The ticket may be split into parts (a parent, not already split). */
  allowSplit?: boolean;
}): string {
  const { ticket, project, context, images } = input;
  const parts = [
    `# Ticket: ${ticket.title}`,
    ticket.description || '(no description)',
    `Repository: ${project.repoFullName} (base branch ${project.defaultBranch}). You are on branch ${ticket.branch}.`,
  ];
  const references = referenceNote(input.references ?? []);
  if (references) parts.push(references);
  if ((input.skippedImages ?? 0) > 0) {
    parts.push(
      `The user attached ${input.skippedImages} image(s) that this local model cannot view. Use the ticket description and any text/PDF attachments; do not use the Read tool on image files.`,
    );
  }
  if (images.length > 0) {
    parts.push(
      `The user attached file(s) to the ticket (images and documents such as PDFs or logs). Open them with the Read tool:\n${images.map((p) => `- ${p}`).join('\n')}`,
    );
  }
  if (context) parts.push(`Conversation on the ticket:\n\n${context}`);
  parts.push(`Before anything is changed, assess this ticket. Do NOT edit any files yet: read the code, work out how you would implement the ticket, and judge the risk of making that change.

Risk is about what could go wrong in production or be hard to undo, not about how much work it is:
- low: local, easily reversed changes (copy, styling, isolated components, tests, docs).
- medium: changes to shared logic or several modules, with good test coverage.
- high: data model or migrations, authentication and permissions, payments or money, public APIs others depend on, deleting or rewriting data, CI/CD or infrastructure, security-sensitive input handling, or wide refactors with weak tests.
- critical: anything that can lose or leak data, break production for every user, or cannot be rolled back.

Then call the kancode submit_risk tool once, in the language of the ticket: the level, a two-sentence summary, the factors that decided it (one per item), and your implementation plan as a short markdown list. Stop after submitting; you will be told whether to implement.`);
  if (input.allowSplit) {
    parts.push(
      `Also decide whether this ticket should be split. Split only when one agent run is clearly too big for it (many independent areas, a long sequence of steps that each deserve their own review) – most tickets should NOT be split. When splitting, pass \`parts\` to submit_risk: 2–8 ordered parts, each a self-contained title and description that one run can finish and verify. The parts run one after another on one shared branch and end in one pull request, so later parts may build on earlier ones. The risk level and plan still cover the whole ticket.`,
    );
  }
  return parts.join('\n\n');
}
