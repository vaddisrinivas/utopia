# ADR 0022: No data loss, ever

- Status: Accepted
- Date: 2026-12-12

## Context

The owner's hard rule, relayed to this lane by a session working for the owner on 2026-12-12. Sync merges edits per cell; the conflict history keeps overwritten edits for a year ([sync format](../maintainer/sync-format.md)). Compaction and migrations are places where data could be dropped.

## Decision

1. **No data loss.** Every version is kept until a person, or an AI that person approves, resolves it.
2. **Conflicts are shown in a friendly diff**, so the person sees what was lost and can choose.
3. **Security is never traded for speed, size or convenience.** A faster sync, a smaller build or an easier flow that weakens a protection is not accepted.

## Why

- Silent loss of a note, an expense or a list breaks trust faster than any bug.
- Keeping versions costs storage; the owner accepts that cost.

## Consequences

- Compaction and any migration must keep an older version until it is resolved, or snapshot first (see the lessons review L3).
- Review rule: any change that can drop data, or weaken security, is rejected unless it meets this ADR. It is listed in [CONTRIBUTING.md](../../CONTRIBUTING.md#review-rules).
- Known exceptions today are listed in [known limits](../guide/known-limits.md): the sync compaction horizon (180 days) and the conflict history limit (a year, 200 entries). These are open for review against this ADR.
