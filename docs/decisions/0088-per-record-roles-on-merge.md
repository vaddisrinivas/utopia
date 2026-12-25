# ADR 0088: Per-record roles enforced on merge

- Status: Accepted — orchestrator under owner delegation 2026-12-17; necessity: primitive
- Date: 2026-12-17

## Context

Share roles (ADR 0044) are per app: an editor may change every row. 2.8 item #7 needs owner/editor/viewer per row (contract `data.record-roles`, ADR 0083), e.g. a family list where only the author edits a row.

## Decision

`packages/runtime/session/shared.ts` gets a pure `guardRows(before, after, rules, by, at)`: for each row with rules, an edit needs row role owner or editor, a delete needs owner; the share owner key is always row owner. A refused change is reverted to `before` and returned as a `Conflict` (the refused version as `other`), so nothing is lost and the existing conflict UI settles it. Rules come from the `data.record-roles` contract; no storage or wire change. Rows without rules are untouched. Tables are `{rowId: value}` maps under `data[app]`.

## Consequences

- Backward compatibility kept: no rules, no change; old builds ignore rules (they enforce app roles only).
- Wiring `guardRows` into each device's merge round is the host's call; this lane ships the primitive and tests.
- Withdrawn 2026-12-23: `guardRows` and the check in each push are out, as no app and no screen ever used them. The contract `data.record-roles` stays as published.
