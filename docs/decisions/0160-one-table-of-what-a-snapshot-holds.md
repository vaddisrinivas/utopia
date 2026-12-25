# ADR 0160: One table of what a library snapshot holds

- Status: Accepted by the front desk 2026-12-23
- Date: 2026-12-22
- Related: ADR 0047, ADR 0062, ADR 0108

## Context
A snapshot is what sync merges. Its fields were listed by hand in seven places: where it is read, where it is taken in, the merge engine's list of whole entries, the shared folder's index (three times) and the backup file. The lists had drifted. Four fields were sent as last synced when their stored value could not be read; withdrawn passes, push addresses and workspaces were left out, and the merge took that for a delete. A device that joined later never got them, so a withdrawn pass worked there.

## Decision
`packages/util/snapshot.ts` names every field once and says whether an entry merges whole, is shown in the shared folder and goes into a backup. `packages/device/device.ts` holds one read and one take per field. The types tie the two together: a field without a line does not compile, nor does a backup field that is not checked when a backup is read.

What can't be read is always sent as last synced.

## Why
The question "what happens to this field elsewhere" is asked when the field is added, not when someone loses it.

## Alternatives considered
- Deriving the table from the snapshot at run time: a field that is missing is the very fault to catch.
- Adding the missing cases only: the next field would drift again.

## Consequences
- No stored or sent format changes: `utopia.json`, the merge content and backup files hold the same fields in the same order.
- A backup still leaves out the language and the look. That is a choice in the table now, and can be changed there.
