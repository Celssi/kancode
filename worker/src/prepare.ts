import type { McpServerConfig } from './mcpConfig.ts';
import { errorMessage } from '../../shared/errors.ts';
import { docOf } from '../../shared/firestore.ts';
import {
  agentServerConfig,
  MCP_PRIVATE_DOC,
  McpServerList,
} from '../../shared/mcp.ts';
import { continuationNote } from '../../shared/resume.ts';
import {
  isValidRepoName,
  resolveReferenceRepos,
  type ReferenceCheckout,
} from '../../shared/referenceRepos.ts';
import { attachmentsForAgent } from '../../shared/attachments.ts';
import type { LlmProvider, Project, Run, Ticket } from '../../shared/types.ts';
import { downloadAttachments } from './attachments.ts';
import { RUN_ID, WORKDIR, db } from './config.ts';
import type { EventLog } from './events.ts';
import { referenceToken } from './githubAccess.ts';
import type { RunContext } from './lifecycle.ts';
import { cloneReference, type RepoSession } from './repo.ts';

/**
 * The project's MCP servers for the agent. A broken config is logged and
 * skipped: the agent can work without them.
 */
export async function loadMcpServers(
  projectId: string,
  log: EventLog
): Promise<Record<string, McpServerConfig>> {
  const snap = await db.doc(`projects/${projectId}/${MCP_PRIVATE_DOC}`).get();
  if (!snap.exists) return {};
  const parsed = McpServerList.safeParse(snap.get('servers') ?? []);
  if (!parsed.success) {
    log.add('error', 'Projektin MCP-asetukset ovat virheelliset; ohitetaan.');
    return {};
  }
  if (parsed.data.length > 0) {
    log.add(
      'status',
      `MCP-palvelimet: ${parsed.data.map(s => s.name).join(', ')}`
    );
  }
  return Object.fromEntries(
    parsed.data.map(server => [server.name, agentServerConfig(server)])
  );
}

/** Attachments for the agent; a failed download is logged and skipped. */
export async function loadImages(
  ticket: Ticket,
  log: EventLog,
  provider: LlmProvider
): Promise<{ paths: string[]; skippedImages: number }> {
  const { attachments, skippedImages } = attachmentsForAgent(
    ticket.attachments,
    provider
  );
  if (skippedImages > 0) {
    log.add(
      'status',
      `${skippedImages} kuvaa ohitettiin (paikallinen malli ei tue vision-kuvia)`
    );
  }
  const paths = await downloadAttachments(
    { ...ticket, attachments },
    `${WORKDIR}/../attachments`
  ).catch(error => {
    log.add('error', `Liitteiden lataus epäonnistui: ${errorMessage(error)}`);
    return [] as string[];
  });
  if (paths.length) {
    log.add('status', `${paths.length} liitettä annettu agentille`);
  }
  return { paths, skippedImages };
}

/**
 * Clones the ticket's reference repos next to the working tree. A repo that
 * fails to clone is logged and left out; the run continues with the rest.
 */
export async function loadReferences(
  ticket: Ticket,
  log: EventLog,
  reuse: boolean
): Promise<ReferenceCheckout[]> {
  const snap = await db.collection('projects').get();
  const projects = snap.docs.map(doc => docOf<Project>(doc));
  const names = resolveReferenceRepos(ticket, projects).filter(isValidRepoName);
  const byRepo = new Map(
    projects.map(project => [project.repoFullName.toLowerCase(), project])
  );
  const loaded = await Promise.all(
    names.map(async repoFullName => {
      const refProject = byRepo.get(repoFullName.toLowerCase());
      if (!refProject) return null;
      try {
        const token = await referenceToken(repoFullName);
        if (!token) throw new Error('Kancode ei antanut lukuoikeutta.');
        const dir = await cloneReference({
          root: `${WORKDIR}/../references`,
          repoFullName,
          reuse,
          token,
        });
        log.add('status', `Viiterepo ${repoFullName}`);
        return { repoFullName, dir };
      } catch (error) {
        log.add(
          'error',
          `Viiterepon ${repoFullName} lataus epäonnistui: ${errorMessage(error).slice(0, 300)}`
        );
        return null;
      }
    })
  );
  return loaded.filter(item => item !== null);
}

/** Commits already on the branch, plus the previous run's note, for the next attempt. */
export async function loadPriorWork(
  ctx: RunContext,
  repo: RepoSession,
  project: Project
): Promise<string | null> {
  try {
    const count = await repo.commitsAhead(project.defaultBranch);
    if (count <= 0) return null;
    const snap = await db
      .collection('runs')
      .where('ticketId', '==', ctx.run.ticketId)
      .orderBy('startedAt', 'desc')
      .limit(5)
      .get();
    const previous = snap.docs
      .map(doc => docOf<Run>(doc))
      .find(item => item.id !== RUN_ID);
    return continuationNote({
      commitsAhead: count,
      previous: previous
        ? {
            status: previous.status,
            error: previous.error,
            summary: previous.summary,
          }
        : null,
    });
  } catch (error) {
    // Without the note the agent still sees the commits; carry on.
    ctx.log.add(
      'error',
      `Aiemman työn tarkistus epäonnistui: ${errorMessage(error).slice(0, 500)}`
    );
    return null;
  }
}
