import type { Firestore } from 'firebase-admin/firestore';
import { docOf } from './firestore.ts';
import {
  isSplitPart,
  splitChainEnqueueExtras,
  type SplitChainEnqueueExtras,
} from './splitChain.ts';
import type { Project, Ticket } from './types.ts';

export type SplitChainContext = {
  parent: Ticket | null;
  parts: Ticket[];
  partIndex: number;
};

/** Parent ticket and ordered parts for a split-chain run. */
export async function loadSplitChainContext(
  db: Firestore,
  ticket: Ticket
): Promise<SplitChainContext> {
  const parentId = ticket.splitFromTicketId?.trim();
  if (!parentId) {
    return { parent: null, parts: [], partIndex: 0 };
  }
  const parentSnap = await db.collection('tickets').doc(parentId).get();
  const parent = parentSnap.exists ? docOf<Ticket>(parentSnap) : null;
  const partIds = parent?.splitIntoTicketIds ?? [];
  const parts: Ticket[] = [];
  if (partIds.length > 0) {
    const snaps = await db.getAll(
      ...partIds.map(id => db.collection('tickets').doc(id))
    );
    const byId = new Map(
      snaps.filter(s => s.exists).map(s => [s.id, docOf<Ticket>(s)])
    );
    for (const id of partIds) {
      const part = byId.get(id);
      if (part) parts.push(part);
    }
  }
  const idx = parts.findIndex(p => p.id === ticket.id);
  return {
    parent,
    parts,
    partIndex: idx >= 0 ? idx + 1 : parts.length > 0 ? 1 : 0,
  };
}

export async function enqueueOptionsForSplitPart(
  db: Firestore,
  ticket: Ticket,
  project: Project
): Promise<SplitChainEnqueueExtras> {
  if (!isSplitPart(ticket)) return {};
  const chain = await loadSplitChainContext(db, ticket);
  return splitChainEnqueueExtras(
    ticket,
    chain.parent,
    project,
    chain.partIndex,
    chain.parts.length || 1
  );
}
