import { OAuth2Client } from 'google-auth-library';
import { docOf } from '@shared/firestore';
import { dueDeploys } from '@shared/deploy';
import { checkDeploy, evaluateTicketCi } from '@shared/flow';
import { ciRecheckDue, tickCallerAllowed } from '@shared/tick';
import type { Ticket } from '@shared/types';
import { adminDb } from '@/lib/server/admin';
import { purgeExpired } from '@/lib/server/oauthStore';
import { route } from '@/lib/server/route';
import { purgeDeliveries } from '@/lib/server/webhookDeliveries';
import { dispatch } from '@/lib/server/runs';

const APP_URL = process.env.APP_URL || 'https://kancode.celssi.fi';
const SCHEDULER_ACCOUNT =
  process.env.TICK_SERVICE_ACCOUNT ||
  'kancode-scheduler@celssi.iam.gserviceaccount.com';

const oidc = new OAuth2Client();

/** The Google OIDC token's claims, or null when it does not verify. */
async function callerClaims(request: Request) {
  const header = request.headers.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return null;
  try {
    const ticket = await oidc.verifyIdToken({
      idToken: token,
      audience: `${APP_URL}/api/tick`,
    });
    return ticket.getPayload() ?? null;
  } catch {
    // Not a Google-signed token for this endpoint.
    return null;
  }
}

/**
 * Called by Cloud Scheduler every few minutes. Webhooks and finishing runs
 * normally drive the queue; the tick catches what they miss: dead runs
 * (no heartbeat) are failed and queued runs started, PRs whose CI result
 * never arrived are read from GitHub, as are deploys whose result never
 * arrived, and expired OAuth tokens and webhook delivery ids are purged.
 */
export const POST = route({ auth: false }, async ({ request }) => {
  const allowed = tickCallerAllowed(await callerClaims(request), {
    email: SCHEDULER_ACCOUNT,
    audience: `${APP_URL}/api/tick`,
  });
  if (!allowed) return new Response('Unauthorized', { status: 401 });

  await dispatch();

  const db = adminDb();
  const now = Date.now();
  const review = await db
    .collection('tickets')
    .where('status', '==', 'review')
    .get();
  const due = review.docs
    .map(doc => docOf<Ticket>(doc))
    .filter(ticket => ciRecheckDue(ticket, now));
  await Promise.all(
    due.map(ticket =>
      evaluateTicketCi(db, ticket.id).catch(error =>
        console.error(`CI recheck failed for ${ticket.id}`, error)
      )
    )
  );
  // A recheck may have queued a fix run.
  if (due.length > 0) await dispatch();
  const deploys = await dueDeploys(db, now).catch(error => {
    console.error('Listing pending deploys failed', error);
    return [];
  });
  await Promise.all(
    deploys.map(id =>
      checkDeploy(db, id).catch(error =>
        console.error(`Deploy recheck failed for ${id}`, error)
      )
    )
  );
  const [purged, deliveries] = await Promise.all([
    purgeExpired(db).catch(error => {
      console.error('Purging OAuth tokens failed', error);
      return 0;
    }),
    purgeDeliveries(db).catch(error => {
      console.error('Purging webhook deliveries failed', error);
      return 0;
    }),
  ]);
  return {
    rechecked: due.length,
    deploys: deploys.length,
    purged: purged + deliveries,
  };
});
