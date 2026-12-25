# ADR 0131: an embedded view keeps its runtime over a redraw

- Status: Accepted by the front desk 2026-12-22, core access by the owner (entry COREFIX, 67949e189)
- Date: 2026-12-22
- Related: ADR 0129

## Context
`viewOf` returned a new object at each draw, so `Embed {app, view}` started a new runtime and what was typed in it was lost.

## Decision
The view is computed once per package and view name.

## Consequences
The runtime still starts again when the shared data it was given changes. No stored or exchanged format changes.
