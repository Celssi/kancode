---
name: react-doctor
description: Scan Kancode's React code with React Doctor and fix what it finds. Use after changing components, hooks or anything under src/, before committing React code, when the user types /doctor, or asks to check, triage or clean up React diagnostics.
---

# React Doctor

React Doctor scores the React code 0–100 for correctness, performance and maintainability. This repo is kept at **100 with no warnings**: `npm run doctor` fails on any warning (`--blocking warning`). It runs without telemetry (`--no-telemetry`), so nothing is sent to react.doctor.

## After changing React code

```bash
npx react-doctor . --yes --no-telemetry --scope changed --verbose
```

Fix anything new before committing. The pre-commit hook runs the same check on staged files.

## Full scan / cleanup

```bash
npm run doctor                                   # pass/fail
npx react-doctor . --yes --no-telemetry --verbose # every rule and file
```

`--verbose` prints the directory with the full diagnostics: `diagnostics.json` and one `react-doctor--<rule>.txt` per rule, holding the message and the docs link. Read it before fixing.

## How to fix

1. Treat each finding as a hypothesis. Read the code before changing it.
2. Fix the cause, not the symptom. Common fixes used here:
   - **State reset when a dialog opens:** the parent gives the dialog a new `key` from the open handler (`HomePage.tsx`). Don't use `setState` in an effect.
   - **Value that only depends on props/state:** derive it during render instead of copying it into state.
   - **Object URLs:** create them in the event handler and revoke them on remove and on unmount (`usePendingImages` in `Attachments.tsx`).
   - **Big components:** split them into named sub-components or hooks in the same file (`TicketDrawer.tsx`).
3. Re-run `npm run doctor`, plus `npm run lint` and `npx tsc --noEmit`.

## Suppressing a false positive

Only when the code is right as it is (for example, an intentionally sequential `await` in a loop). Put a reason on the line above, then the suppression directly above the flagged line:

```ts
// One claim at a time: the running count decides whether the next run may start.
// react-doctor-disable-next-line react-doctor/async-await-in-loop
const claimed = await db.runTransaction(...);
```

Never change React Doctor's config to silence a rule. If unsure why a rule fires, run `npx react-doctor why <file>:<line>`.
