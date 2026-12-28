# ADR 0196: a synced series notes which showings Google moved

- Status: Accepted (the owner delegated the decision on 26 December 2026)
- Date: 2026-12-27
- Related: ADR 0022 (no data loss)

## Context

A showing moved here is never sent to Google, so Google's copy of the series lacks it. A sync that takes Google's newer copy must keep it. A showing moved in Google comes in as the same kind of entry in `moved`. When Google puts it back, its copy lacks it too. The entries alone cannot tell "never sent" from "put back".

## Decision

An event read from Google has `gmoved`: the days (as in `moved`) whose showing Google moved. A sync that takes the newer copy keeps the moves that are not in it, as long as the series still has the same date, time and rule. An entry in `moved` may also have `place` and `notes`, beside its `title`, when a calendar file gives that showing its own.

## Why

It records the one fact that is missing, where it is known.

## Alternatives considered

- Keeping every move: one that Google put back stays here for ever.
- Keeping none: a sync undoes what was moved here.
- Sending moves to Google: better in the end, but needs a request for each showing.

## Consequences

Both fields are optional. 2.8.8 and later read these events as before and ignore them. A series synced before this has no `gmoved`, so its moves count as made here until Google next sends a newer copy with moves. The app data version stays.
