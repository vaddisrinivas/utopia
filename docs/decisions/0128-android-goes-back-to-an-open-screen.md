# ADR 0128: on Android a link to an open screen goes back to it

- Status: Accepted by the owner 2026-12-22 (entry BLANK in core-allow.yaml, commit 67949e189)
- Date: 2026-12-22
- Related: ADR 0118 (blank Home on iOS), ADR 0090 (core entries)

## Context
A link to an app that is already in the stack makes `getId` move that screen to the top. Android's native stack then draws screens over each other, or nothing: 47 of 130 opens on an emulator were wrong, in 2.8.7 as well. A bare link sometimes showed a header named "index".

## Options
1. Take `getId` away on Android: 4 of 130 still wrong, and route names as headers.
2. No animation: still stacked, 7 of 7.
3. Turn "move the open screen to the top" into "go back to it".

## Decision
Option 3, on Android only (`src/shell/popTo.ts`, given to the stack in `src/app/_layout.tsx`): 0 of 130 wrong. `getId` stays. The layout also says that Home has no header.

## Consequences
- The screens above the one linked to are closed; Back goes to what was under it.
- It uses expo-router's `UNSTABLE_router`, so check it at each upgrade of the router.
- No stored or exchanged format changes.

The commit that makes this change is `875d07a06`.
