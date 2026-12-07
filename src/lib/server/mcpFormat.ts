import type {
  Project,
  Run,
  Ticket,
  TicketComment,
  TicketDraft,
} from '../../../shared/types.ts';

/*
 * Plain-text views for the MCP server's replies. Pure, so they are tested
 * without Firestore.
 */

export function formatProject(
  project: Pick<Project, 'id' | 'name' | 'repoFullName'>
) {
  return `- ${project.name} (${project.repoFullName}) · id ${project.id}`;
}

export function formatTicketLine(
  ticket: Pick<Ticket, 'id' | 'title' | 'status' | 'priority' | 'prNumber'>
) {
  const pr = ticket.prNumber ? ` · PR #${ticket.prNumber}` : '';
  const priority = ticket.priority === 'normal' ? '' : ` · ${ticket.priority}`;
  return `- [${ticket.status}] ${ticket.title}${priority}${pr} · id ${ticket.id}`;
}

export function formatTicket(
  ticket: Ticket,
  comments: Pick<TicketComment, 'author' | 'body'>[],
  run: Pick<Run, 'kind' | 'status' | 'summary' | 'error' | 'costUsd'> | null
): string {
  const parts = [
    `# ${ticket.title}`,
    `Status: ${ticket.status} · priority: ${ticket.priority} · id: ${ticket.id}`,
  ];
  if (ticket.prUrl) parts.push(`PR: ${ticket.prUrl} (CI: ${ticket.ciState})`);
  if (ticket.blockedBy?.length) {
    parts.push(`Blocked by: ${ticket.blockedBy.join(', ')}`);
  }
  if (ticket.referenceRepos?.length) {
    parts.push(`Reference repos: ${ticket.referenceRepos.join(', ')}`);
  }
  parts.push(ticket.description || '(no description)');
  if (ticket.risk) {
    const decision = ticket.risk.decision ? ` (${ticket.risk.decision})` : '';
    parts.push(
      `## Risk: ${ticket.risk.level}${decision}\n${ticket.risk.summary}\n\n${ticket.risk.factors
        .map(f => `- ${f}`)
        .join('\n')}\n\nPlan:\n${ticket.risk.plan}`
    );
  }
  if (run) {
    const outcome = run.error ?? run.summary;
    parts.push(
      `## Latest run: ${run.kind}, ${run.status}, $${run.costUsd.toFixed(2)}${outcome ? `\n${outcome}` : ''}`
    );
  }
  if (comments.length > 0) {
    parts.push(
      `## Conversation\n${comments.map(c => `${c.author}: ${c.body}`).join('\n\n')}`
    );
  }
  return parts.join('\n\n');
}

/** A proposed ticket (refine or split), ready to pass to create_ticket. */
export function formatDraft(draft: TicketDraft, heading = '#') {
  return `${heading} ${draft.title}\n\nPriority: ${draft.priority}\n\n${draft.description}`;
}

/** Split proposals, numbered so the client can create the ones it wants. */
export function formatDrafts(drafts: TicketDraft[]) {
  if (drafts.length === 0) return 'No proposals.';
  return drafts
    .map((draft, i) =>
      formatDraft({ ...draft, title: `${i + 1}. ${draft.title}` }, '##')
    )
    .join('\n\n');
}
