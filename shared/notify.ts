import { createHash } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import webpush from 'web-push';
import { errorMessage } from './errors.ts';
import type { Ticket, TicketStatus } from './types.ts';

/** A browser's Web Push subscription, as `PushSubscription.toJSON()` gives it. */
export interface PushSubscriptionRecord {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  createdAt: number;
}

export const PUSH_COLLECTION = 'pushSubscriptions';

export interface TicketNotification {
  title: string;
  body: string;
  /** Opens the ticket. */
  url: string;
  /** One notification per ticket: a newer one replaces it. */
  tag: string;
}

const MESSAGES: Partial<Record<TicketStatus, string>> = {
  needs_input: 'Agentti kysyy',
  needs_approval: 'Riskiarvio odottaa lupaasi',
  review: 'PR valmis katselmoitavaksi',
  failed: 'Epäonnistui',
  done: 'Valmis',
};

/** The notification for a ticket reaching a status, or null for none. Pure. */
export function notificationFor(
  ticket: Pick<Ticket, 'id' | 'title'>,
  status: TicketStatus
): TicketNotification | null {
  const title = MESSAGES[status];
  if (!title) return null;
  return {
    title,
    body: ticket.title,
    url: `/?ticket=${ticket.id}`,
    tag: `ticket-${ticket.id}`,
  };
}

/** The document id for a subscription: endpoints are long URLs. */
export function subscriptionId(endpoint: string): string {
  return createHash('sha256').update(endpoint).digest('hex');
}

/** VAPID keys from the environment; null turns notifications off. */
export function vapidKeys(): { publicKey: string; privateKey: string } | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  return publicKey && privateKey ? { publicKey, privateKey } : null;
}

/**
 * Tells every subscribed device that a ticket reached a status. Never
 * throws: a failed notification must not fail the transition it reports.
 */
export async function notifyTicket(
  db: Firestore,
  ticketId: string,
  status: TicketStatus
): Promise<void> {
  const keys = vapidKeys();
  if (!keys || !MESSAGES[status]) return;
  try {
    const snap = await db.collection('tickets').doc(ticketId).get();
    const message = notificationFor(
      { id: ticketId, title: (snap.get('title') as string) ?? '' },
      status
    );
    if (!message) return;
    const subscriptions = await db.collection(PUSH_COLLECTION).get();
    const payload = JSON.stringify(message);
    const options = {
      vapidDetails: {
        subject: process.env.VAPID_SUBJECT || 'https://kancode.celssi.fi',
        ...keys,
      },
      TTL: 24 * 60 * 60,
    };
    await Promise.all(
      subscriptions.docs.map(doc =>
        webpush
          .sendNotification(
            doc.data() as PushSubscriptionRecord,
            payload,
            options
          )
          .catch(async (error: { statusCode?: number }) => {
            // The browser dropped the subscription: forget it.
            if (error.statusCode === 404 || error.statusCode === 410) {
              await doc.ref.delete();
              return;
            }
            console.error('Push failed', errorMessage(error));
          })
      )
    );
  } catch (error) {
    console.error('Notifying failed', errorMessage(error));
  }
}
