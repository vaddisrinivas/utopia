# ADR 0135: an edit made under a renamed field's old name

- Status: Accepted by the front desk 2026-12-22
- Date: 2026-12-22
- Related: ADR 0066 (versioned app data), ADR 0022 (both versions of a clash are kept)

## Context
An app can rename a field in a new version. A device still on the older version writes the old name into data that is already upgraded. The newer version reads only the new name, so that edit was in the file and on no screen, and nobody was told.

## Decision
When a merge ends (`take` in `packages/runtime/session/crdt.ts`), data that is at its app file's `dataVersion` is checked for live cells under an old name:
- The later of the old and the new cell, by the stamps they already carry, stands under the new name. The old name is removed.
- The other version becomes an open conflict: each device wrote without seeing the other's field.
- A new field that was removed gives way to a value under the old name.
- It counts only for `rename` and `move` steps that keep a field in its place, and only when the app no longer mentions the old name.

The cells written are ordinary ones and every device works out the same ones. The synced format does not change, and v2.8.7 merges them as it does any edit.

## Why
The stamps are already in the store on every device, so no file of times is needed and nothing new can get lost.

## Alternatives considered
- Stamp an upgrade's cells with the time of the value they move. Then an edit made before the upgrade would win too. But a compaction floor can drop such old stamps on a device that was away for a while: a value could go. Not taken.
- A local file with the time of each moved value. It would settle the case below by itself, on the device that upgraded only. Open.

## Consequences
- An edit made on the older device before the upgrade, and synced after it, does not win: the upgrade's stamp is later. It stays as an open conflict under the old name; choosing it puts it under the new name.
- The older version shows the renamed field blank. Someone who deletes an item there deletes the newer text in it too, once that text has synced to the device. It is an ordinary delete of the whole item.
- Two devices, one on v2.8.7's merge code, 3,000 random histories: 0 lost, 0 mixed; in 1,580 an edit is kept as an open conflict only. Before, over the first 800 of those: 372 lost, 453 mixed.
- Not covered, as before: `split`, op lists, a rename that changes the parent, a renamed list or object, an old name the app still uses, and a shared space that does not carry the app file.
