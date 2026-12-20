# ADR 0090: Core ratchet: core access is granted in one owner-only file, and the core can only shrink

- Status: Accepted (owner, 2026-12-17: "ok for 1,3 do now")
- Date: 2026-12-17

## Context

[ADR 0059](0059-core-freeze.md) froze the core, but the enforcement had holes. `scripts/lane.sh` `forbidden()` let any lane id starting with `R` (plus S1, N2, P1, A1, hard-coded in a regex) edit core. Any lane could raise the `src` ceiling in `scripts/size-budget.json` with a free-text `why`; four lanes did it in one evening (R94, R95, R96, R97). Every lane edited that one file, so merges conflicted. In each case the change belonged in an extension point (the `visible` binding, theme tokens), not in core.

## Decision

1. `docs/decisions/core-allow.yaml` is the only place core access is granted: entries `{lane, status, paths, maxNet, reason, approvedBy: owner, date}` and a `budget` section holding the `src` ceiling and its `raises`.
2. `lane.sh forbidden()` lets a lane touch core only through an `open` entry for its exact id (read from master, so a lane cannot grant itself access) covering those paths, and its net core lines against its merge-base must be at most `maxNet`. No lane id is special any more.
3. The `src` ceiling moved out of `size-budget.json` into the yaml. `size:code` fails if it rises against master without a new `budget.raises` entry. After each merge, `merge-lane.sh` lowers it to the new total if core shrank and commits that.
4. Owner-only edits: `.claude/settings.json` denies Edit/Write on the yaml to agents; `scripts/commit-msg.mts` refuses a commit that changes it unless the message has the trailer `Approved-by: owner` and the commit is not made inside `.claude/worktrees/`. A commit that only lowers `budget.src` (the ratchet) is exempt.
5. `lane.sh check` always runs the fast whole-repo invariant tests listed in `scripts/always-tests.txt`, so a lane cannot pass while master goes red on a count ceiling.

## Policy

Owner, 2026-12-17: "core should follow all kinds of software principles applicable like SOLID principles, design principles, data patterns etc. ... extensible composable etc but alterations are supposed to be once in 2 years with significant breaking changes from the underlying deps or with extremely impossible new requirements or things that can be better done in core than outer layers".

The only admissible reasons for a core change: `dep-break` (a significant breaking change in an underlying dependency), `impossible` (a requirement outer layers genuinely cannot meet), `better-in-core` (a measurable reason it belongs in core: performance, security, single source of truth). Expected cadence: about once in 2 years. The default answer is the outer layers: the kit registry (ADR 0091), theme tokens, app JSON. Every open entry in `core-allow.yaml` carries `reason`, a non-empty `whyNotOuter` and `principles` (the SOLID/design principle it keeps, e.g. "OCP: adds an extension point, no behaviour change for existing components"); `lane.sh check` rejects an entry missing any. The owner signs every entry.

## Why

A rule that a lane can edit around is advice. Putting grants in one reviewed file, outside every lane's normal edit set, makes each core touch an explicit owner decision with a size cap, and removes the shared-file merge conflicts.

## Alternatives considered

- Keep the regex exception list: already failed (any R lane passed).
- Owner-signed commits (GPG/SSH signature check): the real guarantee, since the trailer and the deny rule can be bypassed by anything with shell access. Not done now; an option for later.
- CODEOWNERS on GitHub: needs the public review flow; lanes merge locally.

## Consequences

This is friction, not cryptographic security: an agent with a shell can still edit the file or write the trailer. It stops accidents and casual routing-around, and makes any bypass visible in the diff. Lanes without an entry that touch core fail `lane.sh check` and merge. The owner grants access by committing an entry (with `Approved-by: owner`) before the lane starts. `size-budget.json` no longer has `src`. A staged file whose blob equals master's (a lane merging master) is not an edit, so merges are never blocked by these rules.
