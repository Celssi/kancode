# Kancode

AI SDLC kanban: tickets on a board are implemented end to end by Claude agents (Agent SDK) in connected GitHub repos.

- Web app: Next.js 16 (App Router, `output: 'standalone'`), React 19, Chakra UI 3, Firebase Auth + Firestore (project `kancode-celssi`). UI text is Finnish. Mobile first; it is a PWA (`public/sw.js`, `public/manifest.json`).
- `shared/`: data model and workflow logic used by both the web app (`@shared/*`) and the runner (relative `.ts` imports). Erasable TypeScript only – the runner runs `.ts` directly with Node 24.
- `worker/`: Cloud Run Job `kancode-runner`, one execution per agent run (`RUN_ID`). Clones the repo with a GitHub App installation token, runs the agent, verifies, pushes, opens the PR.
- Flow: start → `runs/{id}` queued → `dispatchQueuedRuns` starts the job (max 2 concurrent) → PR → GitHub webhook `/api/github/webhook` → merge when CI is green, or a `fix_ci` run when red.
- Only the allow-listed email may sign in (`NEXT_PUBLIC_ALLOWED_EMAILS`, `firestore.rules` via `npm run sync-firestore-rules`).

Checks: `npm run lint`, `npx tsc --noEmit`, `npm test`, `npm run build`, `cd worker && npx tsc -p .`.
Deploy: push to `main` → Cloud Build (`cloudbuild.yaml`) in GCP project `celssi`. Firestore rules: `firebase deploy --only firestore`.

Next.js in this repo is newer than most training data: read `node_modules/next/dist/docs/` before using unfamiliar APIs.
