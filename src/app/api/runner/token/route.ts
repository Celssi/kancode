import { HttpError } from '@shared/errors';
import { docOf } from '@shared/firestore';
import { loadTicket } from '@shared/flow';
import { scopedInstallationToken } from '@shared/github';
import { resolveReferenceRepos } from '@shared/referenceRepos';
import {
  mayGrantTokens,
  runnerTokenRequests,
  type RunnerTokens,
} from '@shared/runnerAuth';
import type { Project } from '@shared/types';
import { adminDb } from '@/lib/server/admin';
import { route } from '@/lib/server/route';
import { authorizedRun, RunnerRequest } from '@/lib/server/runnerAuth';

/**
 * Installation tokens for a running run: its own repo (push, PR) and its
 * reference repos (read). The runner has no GitHub App key; it calls this
 * at the start and again before a token expires.
 */
export const POST = route(
  { auth: false, body: RunnerRequest },
  async ({ request, body }): Promise<RunnerTokens> => {
    const run = await authorizedRun(request, body.runId);
    if (!mayGrantTokens(run, Date.now())) {
      throw new HttpError(409, 'Ajo ei ole käynnissä.');
    }
    const db = adminDb();
    const loaded = await loadTicket(db, run.ticketId);
    if (!loaded || loaded.project.id !== run.projectId) {
      throw new HttpError(404, 'Tikettiä tai projektia ei löydy.');
    }
    const projects = (await db.collection('projects').get()).docs.map(doc =>
      docOf<Project>(doc)
    );
    const scope = runnerTokenRequests(
      loaded.project,
      resolveReferenceRepos(loaded.ticket, projects),
      projects
    );
    const [repo, ...references] = await Promise.all([
      scopedInstallationToken(scope.repo),
      ...scope.references.map(item =>
        scopedInstallationToken(item).catch(error => {
          // A reference the app cannot reach is skipped, not fatal.
          console.error('Reference token failed', item.repositories, error);
          return null;
        })
      ),
    ]);
    const refs: RunnerTokens['references'] = {};
    scope.references.forEach((item, index) => {
      const grant = references[index];
      if (!grant) return;
      for (const name of item.repositories) refs[name.toLowerCase()] = grant;
    });
    return { repo, references: refs };
  }
);
