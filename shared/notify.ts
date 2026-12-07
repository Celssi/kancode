import { createHash } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import webpush from 'web-push';
import { errorMessage } from './errors.ts';
import type { DeployState, Ticket, TicketStatus } from './types.ts';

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

/** The notification for a finished deploy, or null while it runs. Pure. */
export function deployNotification(
  ticket: Pick<Ticket, 'id' | 'title'>,
  state: DeployState
): TicketNotification | null {
  if (state === 'pending') return null;
  return {
    title: state === 'success' ? 'Deploy valmis' : 'Deploy epäonnistui',
    body: ticket.title,
    url: `/?ticket=${ticket.id}`,
    tag: `ticket-${ticket.id}`,
  };
}

/** What sending to every subscription came to. */
export interface DeliveryResult<S> {
  sent: number;
  /** Subscriptions the browser dropped (404/410): to be forgotten. */
  expired: S[];
  failed: number;
}

/**
 * Sends to every subscription and sorts out the failures. Never throws:
 * one broken device must not keep the others from hearing. Pure apart
 * from `send`.
 */
export async function deliver<S>(
  subscriptions: S[],
  send: (subscription: S) => Promise<unknown>
): Promise<DeliveryResult<S>> {
  const result: DeliveryResult<S> = { sent: 0, expired: [], failed: 0 };
  await Promise.all(
    subscriptions.map(async subscription => {
      try {
        await send(subscription);
        result.sent++;
      } catch (error) {
        const status = (error as { statusCode?: number } | null)?.statusCode;
        if (status === 404 || status === 410) {
          result.expired.push(subscription);
          return;
        }
        result.failed++;
        console.error('Push failed', errorMessage(error));
      }
    })
  );
  return result;
}

/**
 * Sends a ticket's notification, built from its title, to every
 * subscribed device. Never throws: a failed notification must not fail
 * the change it reports. Without VAPID keys or subscriptions nothing is
 * sent.
 */
async function sendTicketNotification(
  db: Firestore,
  ticketId: string,
  build: (ticket: Pick<Ticket, 'id' | 'title'>) => TicketNotification | null
): Promise<void> {
  const keys = vapidKeys();
  if (!keys) return;
  try {
    const snap = await db.collection('tickets').doc(ticketId).get();
    const message = build({
      id: ticketId,
      title: (snap.get('title') as string | undefined) ?? '',
    });
    if (!message) return;
    const subscriptions = await db.collection(PUSH_COLLECTION).get();
    if (subscriptions.empty) return;
    const payload = JSON.stringify(message);
    const options = {
      vapidDetails: {
        subject: process.env.VAPID_SUBJECT || 'https://kancode.celssi.fi',
        ...keys,
      },
      TTL: 24 * 60 * 60,
    };
    const { expired } = await deliver(subscriptions.docs, doc =>
      webpush.sendNotification(
        doc.data() as PushSubscriptionRecord,
        payload,
        options
      )
    );
    // The browser dropped these subscriptions: forget them.
    await Promise.all(expired.map(doc => doc.ref.delete()));
  } catch (error) {
    console.error('Notifying failed', errorMessage(error));
  }
}

/** Tells every subscribed device that a ticket reached a status. Never throws. */
export async function notifyTicket(
  db: Firestore,
  ticketId: string,
  status: TicketStatus
): Promise<void> {
  if (!MESSAGES[status]) return;
  await sendTicketNotification(db, ticketId, ticket =>
    notificationFor(ticket, status)
  );
}

/** Tells every subscribed device that a ticket's deploy finished. Never throws. */
export async function notifyDeploy(
  db: Firestore,
  ticketId: string,
  state: DeployState
): Promise<void> {
  if (state === 'pending') return;
  await sendTicketNotification(db, ticketId, ticket =>
    deployNotification(ticket, state)
  );
}
