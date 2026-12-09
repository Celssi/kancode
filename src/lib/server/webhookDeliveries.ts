import type { Firestore } from 'firebase-admin/firestore';

/*
 * GitHub redelivers a webhook when the first delivery times out or fails.
 * Each delivery id is handled once; a failed one is released so GitHub's
 * retry can run it again.
 */

const DELIVERIES = 'webhookDeliveries';
/** GitHub redelivers for up to three days. */
const DELIVERY_TTL_MS = 3 * 24 * 60 * 60 * 1000;

/** True when this call owns the delivery; false when it was already seen. */
export async function claimDelivery(
  db: Firestore,
  deliveryId: string
): Promise<boolean> {
  try {
    await db
      .collection(DELIVERIES)
      .doc(deliveryId)
      .create({ expiresAt: Date.now() + DELIVERY_TTL_MS });
    return true;
  } catch (error) {
    // ALREADY_EXISTS: another delivery of the same event got here first.
    if ((error as { code?: number }).code === 6) return false;
    throw error;
  }
}

/** Lets a redelivery of a delivery that failed run again. */
export async function releaseDelivery(
  db: Firestore,
  deliveryId: string
): Promise<void> {
  await db.collection(DELIVERIES).doc(deliveryId).delete();
}

/** Deletes delivery ids GitHub no longer redelivers. */
export async function purgeDeliveries(db: Firestore): Promise<number> {
  const expired = await db
    .collection(DELIVERIES)
    .where('expiresAt', '<', Date.now())
    .limit(400)
    .get();
  if (expired.empty) return 0;
  const batch = db.batch();
  expired.docs.forEach(doc => batch.delete(doc.ref));
  await batch.commit();
  return expired.size;
}
