# ADR 0094: After v2.7.0 a core change is allowed iff an owner core-allow entry covers it

- Status: Accepted
- Date: 2026-12-19

## Context

[ADR 0075](0075-engine-freeze.md) (amendment) froze core after v2.7.0: a core-touching commit needs an Accepted ADR plus "necessity: bug|security|primitive" (scripts/freeze.mts). [ADR 0090](0090-core-ratchet.md) replaced that convention with owner-signed entries in docs/decisions/core-allow.yaml (reason, whyNotOuter, principles, maxNet), enforced by lane.sh and merge-lane.sh. freeze.mts was not updated: 10 commits (LAYOUT1/2, PERF2/3, FAM3 x2, WID1, CORE3, MOT1, EXT1), each covered by an owner entry, failed mirror.sh. Owner: "do the best, I want to release soon".

## Options

1. freeze.mts accepts a commit whose lane id (subject prefix) has an owner-approved core-allow entry whose paths cover every core file it touches; otherwise the old ADR + necessity rule applies.
2. Allowlist of SHAs in a file.
3. Rewrite 10 commit messages to add necessity lines.

## Decision

Option 1. A core change after v2.7.0 is allowed iff an owner core-allow entry covers it; the necessity line is no longer required for covered commits. Uncovered commits still need an Accepted ADR link and a necessity line. [ADR 0059](0059-core-freeze.md) core-guard is unchanged.

## Consequences

- One source of truth for core access (ADR 0090); the freeze step stops contradicting it.
- About +5 lines in scripts/freeze.mts plus tests; no core touched.
- Net-line caps stay in lane.sh/merge-lane, not here.
- Option 2 rots and needs an edit per commit; option 3 rewrites merged history.
- The lane id comes from the subject: a convention, not a signature (same trust level as ADR 0090).
