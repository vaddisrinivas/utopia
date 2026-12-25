# ADR 0139: a header or tab press runs the latest handler

- Status: Accepted by the front desk 2026-12-22, core access by the owner (entry COREFIX, 67949e189)
- Date: 2026-12-22

## Context
`put()` redraws the shell only when a key or label changes, so the drawn button kept the handler of an older draw.

## Decision
What is handed to the shell looks its handler up by key at the press.

## Consequences
No stored or exchanged format changes.
