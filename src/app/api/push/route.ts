import { z } from 'zod';
import { HttpError } from '@shared/errors';
import {
  PUSH_COLLECTION,
  subscriptionId,
  vapidKeys,
  type PushSubscriptionRecord,
} from '@shared/notify';
import { adminDb } from '@/lib/server/admin';
import { route } from '@/lib/server/route';

const Subscription = z.object({
  endpoint: z.string().url().max(2000),
  keys: z.object({
    p256dh: z.string().min(1).max(500),
    auth: z.string().min(1).max(500),
  }),
});

const Endpoint = z.object({ endpoint: z.string().url().max(2000) });

/** The public VAPID key the browser subscribes with. */
export const GET = route({}, async () => {
  const keys = vapidKeys();
  if (!keys) throw new HttpError(503, 'Ilmoituksia ei ole otettu käyttöön.');
  return { publicKey: keys.publicKey };
});

/** Saves this device's subscription. */
export const POST = route<Record<string, string>, z.infer<typeof Subscription>>(
  { body: Subscription },
  async ({ body }) => {
    const record: PushSubscriptionRecord = { ...body, createdAt: Date.now() };
    await adminDb()
      .collection(PUSH_COLLECTION)
      .doc(subscriptionId(body.endpoint))
      .set(record);
    return { ok: true };
  }
);

/** Forgets this device's subscription. */
export const DELETE = route<Record<string, string>, z.infer<typeof Endpoint>>(
  { body: Endpoint },
  async ({ body }) => {
    await adminDb()
      .collection(PUSH_COLLECTION)
      .doc(subscriptionId(body.endpoint))
      .delete();
    return { ok: true };
  }
);
