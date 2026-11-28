import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Firestore } from 'firebase-admin/firestore';
import { z } from 'zod';
import { errorMessage, HttpError } from '@shared/errors';
import { docOf } from '@shared/firestore';
import { loadTicket, mergeTicket } from '@shared/flow';
import {
  newTicket,
  TICKET_STATUSES,
  type Project,
  type Run,
  type Ticket,
  type TicketComment,
} from '@shared/types';
import { refineTicket } from '@/lib/server/claude';
import {
  formatProject,
  formatTicket,
  formatTicketLine,
} from '@/lib/server/mcpFormat';
import {
  answerTicket,
  cancelTicket,
  decideRisk,
  setBlockers,
  startTicket,
} from '@/lib/server/ticketActions';
import { deleteTicketCompletely } from '@/lib/server/cleanup';
import { dispatch } from '@/lib/server/runs';

type ToolResult = {
  content: { type: 'text'; text: string }[];
  isError?: boolean;
};

/** Runs a tool body; failures become a readable tool error, not a crash. */
async function reply(work: () => Promise<string>): Promise<ToolResult> {
  try {
    return { content: [{ type: 'text', text: await work() }] };
  } catch (error) {
    return {
      content: [{ type: 'text', text: errorMessage(error) }],
      isError: true,
    };
  }
}

async function requireTicket(db: Firestore, id: string) {
  const loaded = await loadTicket(db, id);
  if (!loaded) throw new HttpError(404, 'Tikettiä ei löydy.');
  return loaded;
}

const Priority = z.enum(['low', 'normal', 'high']);

/** Kancode's MCP server: the board, tickets and the agent's runs. */
export function kancodeMcpServer(db: Firestore): McpServer {
  const server = new McpServer({ name: 'kancode', version: '1.0.0' });

  server.registerTool(
    'list_projects',
    {
      description: 'List the connected repositories (projects) and their ids.',
    },
    () =>
      reply(async () => {
        const snap = await db.collection('projects').orderBy('createdAt').get();
        const projects = snap.docs.map(d => docOf<Project>(d));
        return projects.map(formatProject).join('\n') || 'No projects.';
      })
  );

  server.registerTool(
    'list_tickets',
    {
      description:
        "List a project's tickets, newest first, optionally only one status.",
      inputSchema: {
        projectId: z.string(),
        status: z.enum(TICKET_STATUSES).optional(),
      },
    },
    ({ projectId, status }) =>
      reply(async () => {
        const snap = await db
          .collection('tickets')
          .where('projectId', '==', projectId)
          .get();
        const tickets = snap.docs
          .map(d => docOf<Ticket>(d))
          .filter(t => !status || t.status === status)
          .toSorted((a, b) => b.updatedAt - a.updatedAt);
        return tickets.map(formatTicketLine).join('\n') || 'No tickets.';
      })
  );

  server.registerTool(
    'get_ticket',
    {
      description:
        'Read a ticket: description, risk assessment, latest run and conversation.',
      inputSchema: { ticketId: z.string() },
    },
    ({ ticketId }) =>
      reply(async () => {
        const { ticket } = await requireTicket(db, ticketId);
        const ref = db.collection('tickets').doc(ticketId);
        const [comments, runs] = await Promise.all([
          ref.collection('comments').orderBy('createdAt').limitToLast(20).get(),
          db
            .collection('runs')
            .where('ticketId', '==', ticketId)
            .orderBy('startedAt', 'desc')
            .limit(1)
            .get(),
        ]);
        const latest = runs.docs[0];
        return formatTicket(
          ticket,
          comments.docs.map(d => d.data() as TicketComment),
          latest ? docOf<Run>(latest) : null
        );
      })
  );

  server.registerTool(
    'create_ticket',
    {
      description:
        'Create a ticket in the backlog of a project; with start=true the agent starts on it right away.',
      inputSchema: {
        projectId: z.string(),
        title: z.string().min(1).max(300),
        description: z.string().max(20000),
        priority: Priority.optional(),
        start: z.boolean().optional(),
      },
    },
    ({ projectId, title, description, priority, start }) =>
      reply(async () => {
        const project = await db.collection('projects').doc(projectId).get();
        if (!project.exists) throw new HttpError(404, 'Projektia ei löydy.');
        const ref = await db.collection('tickets').add(
          newTicket(
            {
              projectId,
              title,
              description,
              priority: priority ?? 'normal',
              status: 'backlog',
            },
            Date.now()
          )
        );
        if (start) await startTicket(db, ref.id);
        return `Created ticket ${ref.id}${start ? ' and started the agent' : ''}.`;
      })
  );

  server.registerTool(
    'refine_ticket',
    {
      description:
        'Rewrite a rough ticket into a clear one the agent can implement. Saves nothing.',
      inputSchema: {
        projectId: z.string(),
        title: z.string().min(1).max(300),
        description: z.string().max(20000),
      },
    },
    ({ projectId, title, description }) =>
      reply(async () => {
        const project = await db.collection('projects').doc(projectId).get();
        if (!project.exists) throw new HttpError(404, 'Projektia ei löydy.');
        const refined = await refineTicket({
          title,
          description,
          repo: project.get('repoFullName') as string,
        });
        return `# ${refined.title}\n\nPriority: ${refined.priority}\n\n${refined.description}`;
      })
  );

  server.registerTool(
    'start_ticket',
    {
      description: 'Start (or rerun) the agent on a ticket.',
      inputSchema: { ticketId: z.string() },
    },
    ({ ticketId }) =>
      reply(async () => {
        const { runId, waitingFor } = await startTicket(db, ticketId);
        return runId
          ? `Agent queued (run ${runId}).`
          : `Waiting for ${waitingFor.join(', ')}; the agent starts when they are done.`;
      })
  );

  server.registerTool(
    'answer_ticket',
    {
      description:
        "Reply on a ticket's conversation; if the agent asked a question, it continues.",
      inputSchema: { ticketId: z.string(), text: z.string().min(1).max(20000) },
    },
    ({ ticketId, text }) =>
      reply(async () => {
        const { resumed } = await answerTicket(db, ticketId, text);
        return resumed ? 'Answered; the agent continues.' : 'Comment added.';
      })
  );

  server.registerTool(
    'decide_risk',
    {
      description:
        'Approve or reject the risk assessment of a ticket waiting for approval (status needs_approval).',
      inputSchema: {
        ticketId: z.string(),
        approve: z.boolean(),
        note: z.string().max(5000).optional(),
      },
    },
    ({ ticketId, approve, note }) =>
      reply(async () => {
        await decideRisk(db, ticketId, { approve, note });
        return approve
          ? 'Approved; the agent implements the plan.'
          : 'Rejected; the ticket is back in the backlog.';
      })
  );

  server.registerTool(
    'cancel_ticket',
    {
      description: "Stop a ticket's agent run and return it to the backlog.",
      inputSchema: { ticketId: z.string() },
    },
    ({ ticketId }) =>
      reply(async () => {
        await cancelTicket(db, ticketId);
        return 'Stopped; the ticket is in the backlog.';
      })
  );

  server.registerTool(
    'merge_ticket',
    {
      description:
        "Squash-merge the ticket's pull request (ticket in review) and move it to done.",
      inputSchema: { ticketId: z.string() },
    },
    ({ ticketId }) =>
      reply(async () => {
        const { ticket } = await requireTicket(db, ticketId);
        if (ticket.status !== 'review' || !ticket.prNumber) {
          throw new HttpError(409, 'Tiketillä ei ole mergettävää PR:ää.');
        }
        await mergeTicket(db, ticketId);
        // Tickets waiting for this one may have been queued.
        await dispatch();
        const after = await requireTicket(db, ticketId);
        return after.ticket.status === 'done'
          ? `Merged PR #${ticket.prNumber}.`
          : 'Merge failed; see the ticket for the reason.';
      })
  );

  server.registerTool(
    'set_blockers',
    {
      description:
        'Set the tickets (same project) that must be done before this ticket starts. Starting a blocked ticket makes it wait in Todo; it starts when the last blocker is done. Pass [] to clear.',
      inputSchema: {
        ticketId: z.string(),
        blockedBy: z.array(z.string()).max(10),
      },
    },
    ({ ticketId, blockedBy }) =>
      reply(async () => {
        const result = await setBlockers(db, ticketId, blockedBy);
        return result.blockedBy.length
          ? `Ticket waits on ${result.blockedBy.join(', ')}.`
          : 'Ticket has no blockers.';
      })
  );

  server.registerTool(
    'delete_ticket',
    {
      description:
        'Delete a ticket with its runs, conversation and attachments. An unmerged PR is closed and its branch deleted.',
      inputSchema: { ticketId: z.string() },
    },
    ({ ticketId }) =>
      reply(async () => {
        await deleteTicketCompletely(db, ticketId);
        await dispatch();
        return 'Deleted.';
      })
  );

  return server;
}
