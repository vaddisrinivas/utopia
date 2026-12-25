# ADR 0130: a hidden app gets no shortcut keys

- Status: Accepted by the front desk 2026-12-22, core access by the owner (entry COREFIX, 67949e189)
- Date: 2026-12-22

## Context
On web the router keeps the app under Settings mounted (`display: none`), and its key listener on the window still ran its actions.

## Decision
`AppKeys` places an empty marker in the app and ignores a key when the marker is not visible (`checkVisibility`). An app that is on screen keeps its keys. A browser without `checkVisibility` behaves as before.

## Why outside the core was not possible
The listener is inside `packages/core/appKeys.tsx`; no prop or event of an outer layer reaches it.

## Consequences
No stored or exchanged format changes.
