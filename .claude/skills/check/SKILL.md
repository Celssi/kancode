---
name: check
description: Run every Kancode quality check (Prettier, oxlint, TypeScript for web and worker, tests, React Doctor, build) and fix what fails. Use when the user types /check, asks to verify or check the code, before committing or opening a PR, or after a larger change.
---

# Check

Every check in order, the same as `npm run check:full`. Run them one at a time so the first failure is easy to see, and fix it before going on:

| Step              | Command                                | Typical fix                                                   |
| ----------------- | -------------------------------------- | ------------------------------------------------------------- |
| 1. Format         | `npm run format:check`                 | `npm run format`                                              |
| 2. Lint           | `npm run lint` (oxlint, warnings fail) | Fix the code; `npm run lint:fix` for safe autofixes           |
| 3. Types (web)    | `npm run typecheck`                    | Real guards instead of `!` or `as`                            |
| 4. Types (worker) | `npm run typecheck:worker`             | Same                                                          |
| 5. Tests          | `npm test`                             | Fix the code, or the test if the behavior change was intended |
| 6. React Doctor   | `npm run doctor`                       | See the `react-doctor` skill                                  |
| 7. Build          | `npm run build`                        | Usually a server/client boundary or env problem               |

Rules:

- Fix the cause. Don't disable a lint rule, skip a test or add a suppression unless the code is right as it is. A suppression always has a reason comment on the line above.
- After fixing, re-run from the step that failed until everything passes.
- New pure logic gets a `*.test.ts` next to it (`shared/`, `src/lib/`, `worker/src/`; `node:test` + `node:assert/strict`).
- Report at the end: which steps passed, what you fixed, and anything you could not verify (e.g. UI behind sign-in, a real agent run).
