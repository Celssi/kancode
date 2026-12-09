import {
  DEFAULT_RISK_THRESHOLD,
  branchName,
  needsApproval,
  type Project,
  type Run,
  type Ticket,
  type TicketRisk,
} from './types.ts';

export function isSplitPart(
  ticket: Pick<Ticket, 'splitFromTicketId'>
): boolean {
  return Boolean(ticket.splitFromTicketId?.trim());
}

/** The backlog ticket that was split into parts. */
export function splitChainRootId(
  ticket: Pick<Ticket, 'splitFromTicketId'>
): string | null {
  return ticket.splitFromTicketId?.trim() || null;
}

/** First part in a blockedBy chain (only this one runs chain-wide risk). */
export function isSplitChainFirstPart(
  ticket: Pick<Ticket, 'splitFromTicketId' | 'blockedBy'>
): boolean {
  return isSplitPart(ticket) && (ticket.blockedBy?.length ?? 0) === 0;
}

export function splitSharedBranchForParent(
  parent: Pick<Ticket, 'id' | 'title' | 'splitSharedBranch'>
): string {
  const stored = parent.splitSharedBranch?.trim();
  if (stored) return stored;
  return branchName(parent);
}

/** Branch all parts of a chain share (null when not a split part). */
export function resolveSplitBranch(
  part: Pick<Ticket, 'branch' | 'splitFromTicketId'>,
  parent: Pick<Ticket, 'id' | 'title' | 'splitSharedBranch'> | null | undefined
): string | null {
  if (!isSplitPart(part)) return null;
  if (!parent) return part.branch?.trim() || null;
  return splitSharedBranchForParent(parent);
}

/** Risk on the part or, for split chains, on the parent. */
export function chainRisk(
  part: Pick<Ticket, 'risk'>,
  parent: Pick<Ticket, 'risk'> | null | undefined
): TicketRisk | null | undefined {
  return part.risk ?? parent?.risk ?? null;
}

/**
 * Whether this run should start with risk assessment. Split chains are
 * assessed once on the parent when the first part runs.
 */
export function shouldAssessForTicket(
  run: Pick<Run, 'kind' | 'riskApproved'>,
  project: Pick<Project, 'riskThreshold'>,
  ticket: Pick<Ticket, 'risk' | 'splitFromTicketId' | 'blockedBy'>,
  parent: Pick<Ticket, 'risk'> | null | undefined
): boolean {
  if (run.riskApproved) return false;
  if ((project.riskThreshold ?? DEFAULT_RISK_THRESHOLD) === 'off') return false;
  if (chainRisk(ticket, parent)) return false;

  if (isSplitPart(ticket)) {
    return (
      isSplitChainFirstPart(ticket) &&
      (run.kind === 'implement' || run.kind === 'resume')
    );
  }

  if (run.kind === 'implement') return true;
  return run.kind === 'resume';
}

/** Enqueue may skip assessment when the parent already has an OK risk. */
export function splitChainRiskApproved(
  parent: Pick<Ticket, 'risk'> | null | undefined,
  project: Pick<Project, 'riskThreshold'>
): boolean {
  const risk = parent?.risk;
  if (!risk) return false;
  if (risk.decision === 'approved') return true;
  if (risk.decision === 'rejected') return false;
  return !needsApproval(risk.level, project.riskThreshold);
}

export function splitChainImplementContext(
  parent: Pick<Ticket, 'risk' | 'title'>,
  part: Pick<Ticket, 'title' | 'description'>,
  partIndex: number,
  partCount: number,
  note?: string
): string {
  const risk = parent.risk;
  if (!risk) return '';
  const base = [
    `Risk level ${risk.level}: ${risk.summary}`,
    `Plan:\n${risk.plan}`,
    note?.trim() ? `Note from the owner:\n${note.trim()}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
  return [
    base,
    `You are implementing **part ${partIndex} of ${partCount}** of the split chain «${parent.title}».`,
    `This ticket's scope:\n\n# ${part.title}\n\n${part.description}`,
    'Earlier parts may already be merged; build on the current branch and prior commits.',
  ].join('\n\n');
}

export function splitChainRiskScope(
  parent: Pick<Ticket, 'title' | 'description'>,
  parts: readonly Pick<Ticket, 'title' | 'description'>[]
): { title: string; description: string } {
  const outline = parts
    .map(
      (part, index) =>
        `${index + 1}. **${part.title}** — ${part.description.split('\n')[0] ?? ''}`
    )
    .join('\n');
  return {
    title: parent.title,
    description: [
      parent.description || '(no description)',
      '',
      'This ticket was split into ordered parts (one shared branch, one pull request). Assess risk for the **whole chain**, not a single part.',
      '',
      'Parts (in run order):',
      outline,
    ].join('\n'),
  };
}

export type SplitChainEnqueueExtras = {
  riskApproved?: true;
  context?: string;
};

export function splitChainEnqueueExtras(
  part: Pick<Ticket, 'splitFromTicketId' | 'title' | 'description'>,
  parent: Pick<Ticket, 'risk' | 'title'> | null,
  project: Pick<Project, 'riskThreshold'>,
  partIndex: number,
  partCount: number
): SplitChainEnqueueExtras {
  if (!isSplitPart(part) || !parent) return {};
  if (!splitChainRiskApproved(parent, project)) return {};
  return {
    riskApproved: true,
    context: splitChainImplementContext(parent, part, partIndex, partCount),
  };
}

export function splitChainWorkNote(
  part: Pick<Ticket, 'title'>,
  partIndex: number,
  partCount: number,
  parent: Pick<Ticket, 'title'>
): string {
  return [
    `Split chain «${parent.title}»: you are implementing part ${partIndex} of ${partCount} (${part.title}).`,
    'The branch is shared with earlier parts; read git history and continue their work.',
  ].join(' ');
}
