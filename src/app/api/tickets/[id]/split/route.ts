import { HttpError } from '@shared/errors';
import { loadTicket } from '@shared/flow';
import type { TicketDraft } from '@shared/types';
import { adminDb } from '@/lib/server/admin';
import { splitTicket } from '@/lib/server/claude';
import { route } from '@/lib/server/route';

/** Claude proposes smaller tickets for a big one. Nothing is saved. */
export const POST = route<{ id: string }>({}, async ({ params }) => {
  const loaded = await loadTicket(adminDb(), params.id);
  if (!loaded) throw new HttpError(404, 'Tikettiä ei löydy.');
  const { ticket, project } = loaded;
  try {
    const tickets: TicketDraft[] = await splitTicket({
      title: ticket.title,
      description: ticket.description,
      repo: project.repoFullName,
      project: {
        agentModel: project.agentModel,
        agentLlmProvider: project.agentLlmProvider,
      },
    });
    return { tickets };
  } catch (error) {
    console.error('Split failed', error);
    throw new HttpError(502, 'Pilkkominen ei onnistunut.');
  }
});
