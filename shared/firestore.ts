import type { DocumentSnapshot } from 'firebase-admin/firestore';

/**
 * A document's data with its id, typed as the collection's model. The
 * documents are written only by Kancode itself, so the shape is trusted.
 */
export function docOf<T extends { id: string }>(snap: DocumentSnapshot): T {
  return { id: snap.id, ...snap.data() } as T;
}
