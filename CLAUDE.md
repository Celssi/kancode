# Kancode

AI SDLC kanban: tickets on a board are implemented end to end by Gemini agents in connected GitHub repos.

- Web app: Next.js 16 (App Router, `output: 'standalone'`), React 19, Chakra UI 3, Firebase Auth + Firestore (project `kancode-celssi`). UI text is Finnish. Mobile first; it is a PWA (`public/sw.js`, `public/manifest.json`).
- `shared/`: data model and workflow logic used by both the web app (`@shared/*`) and the runner (relative `.ts` imports). Erasable TypeScript only – the runner runs `.ts` directly with Node 24.
- `worker/`: Cloud Run Job `kancode-runner`, one execution per agent run (`RUN_ID`). Clones the repo, runs the agent, verifies, pushes, opens the PR. It has no GitHub App key: the dispatcher mints a per-run secret (`shared/runnerAuth.ts`), and the runner trades it at `/api/runner/token` for installation tokens scoped to the run's repos (`worker/src/githubAccess.ts`). Merging goes through `/api/runner/ci`.
- Flow: start → `runs/{id}` queued → `dispatchQueuedRuns` starts the job (max 2 concurrent) → PR → GitHub webhook `/api/github/webhook` → merge when CI is green, or a `fix_ci` run when red. Cloud Scheduler calls `/api/tick` every 10 min as a safety net (dead runs, missed CI results, OAuth cleanup).
- A `fix_ci` run that changes existing tests, adds skips/suppressions, or edits agent-instruction files (`CLAUDE.md`, `AGENTS.md`, …), CI config, or lint/format/typecheck/coverage config holds auto-merge for a person (`shared/testGate.ts`). Adding a nested instruction or lint file counts too (it can override the root). Implementation and review-reply runs are not held by this gate. A later clean `fix_ci` does not clear an earlier hold.
- Local runners: any number of machines run `npm run runner:local`; each heartbeats `runners/{id}` and claims local runs up to its own limit (`shared/dispatch.ts`). Split parts stay on the parent's machine (`shared/runnerPin.ts`).
- Dependencies: `blockedBy` (same project). Start on a blocked ticket parks it in Todo; `transitionTicket` to `done` queues waiting dependents (`queueUnblocked`). Change them only through `setBlockers`.
- Deleting a ticket or project goes through the server (`src/lib/server/cleanup.ts`): runs, comments, attachments, open PR and branch. The rules deny client deletes.
- MCP auth: API keys (`kc_…`, `apiTokens.ts`) or OAuth 2.1 access tokens (`kca_…`, `oauth.ts` pure + `oauthStore.ts`). The owner approves clients on `/oauth/authorize`.
- Only the allow-listed email may sign in (`NEXT_PUBLIC_ALLOWED_EMAILS`, `firestore.rules` via `npm run sync-firestore-rules`).

## Checks

`npm run check` runs every check in order: oxfmt → oxlint → tsc (web) → tsc (worker) → tests → React Doctor. `npm run check:full` adds the build. All must pass before committing; the `/check` skill runs them and fixes failures.

- oxfmt is enforced: a Claude hook formats every edited file, and lefthook (`lefthook.yml`, installed by `npm install`) formats and lints staged files and typechecks the project.
- oxlint is type-aware (`oxlint-tsgolint`) with the same rule set as the xkey Next apps.
- React Doctor stays at 100 (`npm run doctor` fails on any warning; no telemetry). See the `react-doctor` skill. Suppress only a confirmed false positive: a reason comment, then `// react-doctor-disable-next-line react-doctor/<rule>` directly above the line.
- TypeScript is strict with `noUncheckedIndexedAccess`: guard indexed access with a real fallback, not `!`.

## Conventions

- API routes are wrapped in `route()` (`src/lib/server/route.ts`): it checks the user, validates the body with zod, and turns `HttpError` (`shared/errors.ts`) into its status. Don't hand-roll auth checks or error JSON.
- Shared helpers: `errorMessage` / `HttpError` (`shared/errors.ts`), `docOf<T>` for Firestore docs (`shared/firestore.ts`), `transitionTicket` / `loadTicket` / `enqueueRun` (`shared/flow.ts`), `startRunnerJob` (`shared/jobs.ts`). On the client, show failures with `showError` (`src/lib/notify.ts`).
- React: no `setState` in effects. Derive values during render, or reset a component with a `key` set by the event that opens it.
- Worker modules (`worker/src/`): `index.ts` orchestrates clone → setup → agent → checks → review → PR. Pieces: `repo.ts` (git), `session.ts` (agent session and cost), `checks.ts` (setup and verify loop), `reviewLoop.ts`, `pullRequest.ts`, `prompt.ts` and `reviewFormat.ts` (pure), `lifecycle.ts` (finish, fail, SIGTERM, release).
- Tests: `node:test` + `node:assert/strict`, in `*.test.ts` next to the code in `shared/`, `src/lib/` or `worker/src/`. Keep logic pure where possible so it can be tested without Firestore or GitHub (e.g. `decideCiAction`).

Deploy: push to `main` → Cloud Build (`cloudbuild.yaml`) in GCP project `celssi`. Firestore rules: `firebase deploy --only firestore`.

Next.js in this repo is newer than most training data: read `node_modules/next/dist/docs/` before using unfamiliar APIs.
