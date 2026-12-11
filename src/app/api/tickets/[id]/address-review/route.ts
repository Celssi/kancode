import { adminDb } from '@/lib/server/admin';
import { route } from '@/lib/server/route';
import { addressReviewFindings } from '@/lib/server/ticketActions';

/** Sends the review's findings to the agent without restarting the ticket. */
export const POST = route<{ id: string }>({}, ({ params }) =>
  addressReviewFindings(adminDb(), params.id)
);
