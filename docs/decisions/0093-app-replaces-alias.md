# ADR 0093: An app can replace older apps by id (fold duplicates without losing data)

- Status: Accepted
- Note: CONV4 applied it (owner entry a926c8d17). A locked old app is not folded (sealed data is bound to its id). `library.alias(old)` gives the new id.
- Date: 2026-12-18

## Context

[ADR 0089](0089-spec-is-the-source-of-every-app.md): one real family app should stand in for same-shape duplicates (CONV1: 8 same-shape groups, 25 near-duplicate groups, about 58 apps; owner: "fold them"). Today a variant's `replaces` only helps authoring (`scripts/families.mts` rewrites an old file). On a device that already has the old app, its id is a different app: its data (`utopia:data:<id>`), history, grants, flows, lock and signer stay under the old id, so deleting the old file strands people's data. Owner rule: never lose data.

## Decision

1. Spec 2 gets `utopia.replaces: string[]` (kebab ids, same list names and field keys; the family variant already carries it).
2. `library.install(pkg)` (packages/device/device.ts): for each `replaces` id that is installed and is not the new id, once: copy the old app's data, history, grants, flows, opens, lock and signer to the new id when the new id has none yet, keep the old package in History (`library.keep(old, "Replaced by <new>")`), then `library.remove(old)` the old id from `utopia:apps` (its data stays in the trash for the usual period). Deep links, widget ids and shares to the old id resolve through `library.alias(id)`.
3. `check()` (packages/runtime/package.ts): `replaces` is a known utopia key; lint: each id kebab, none equals own id, lists named in the old app (when known) exist in this one.
4. Permissions are never widened by a fold: the new app's grants are the intersection with what the old one held, the rest are asked as for a new install.

## Amendment (ADR 0111 release, security)

The old id is taken over only when the file is one this build ships (`library.install(pkg, why, true)`: built-in catalog, first run), when both are pinned to one publisher, or when the person says yes on `/open` (`Choice.fold`). Any other file that names an installed app in `replaces` (link, file, QR, pasted text, a source's listing, a share) leaves it untouched. Stored formats are unchanged.

## Amendment (2.8.10, late entries)

The old app could still be in use on another device when it was replaced. What was typed there went to that device's Recently removed and never reached the new app. Now, when a round lands on the device that did the replacing (it holds `utopia:alias`), what the removal didn't know of is written into the new app as an edit, so it reaches every device. Only that device does it, since only there somebody or this build said yes to the takeover; where 2.8.8 or 2.8.9 did the replacing, that happens once the device is updated.

- Once: a cell the new app has or ever had isn't written again, so an entry deleted there stays away; nor is one older than the deletes that are still kept (180 days). A single field of an entry deleted there isn't written.
- Another text for a line both have is asked about, when it is of a later time or came in with this round.
- Where the new app is shared, nothing is moved: the others may never have seen the old one. Each late entry is asked about, once, and only a yes puts it in. A share that only another of the person's devices knows of counts where their devices have keys of their own (ADR 0167); without those it can't be seen here.
- Nothing is moved from or into a locked app: it waits until the lock is off.
- An app that this device updated while another one removed it is back with all its data. Put in anew on the device that removed it, it stays empty there.

The leftovers of the old app stay in the store, out of sight, as they did. An entry deleted in the old app on another device, before that device heard of the replacing, stays in the new one. No stored or sent format changes.

## Core diff (not applied; line counts are estimates from the code read)

- packages/device/device.ts: +24 (a `migrate(old, new)` helper over the key families `data history had grant flows opens signer lock`, called from `install`; `alias(id)` map read from `utopia:alias`), 0 removed.
- packages/runtime/package.ts: +3 (KEYS.utopia entry, lint line), 0 removed.
- packages/spec (schema + `format.ts` doc line): +4, generated docs follow by script.
- Net core: about +27 lines in two files; `core-allow.yaml` entry `{lane: CONV4, paths: [packages/device/device.ts, packages/runtime/package.ts], maxNet: 30}` for the owner to add.
- Test: a fold keeps data under the new id, keeps the old file in History, never adds a permission, and an unknown old id is ignored.

## Consequences

- Duplicates fold in the catalog (CONV4) without stranding saved data; no new storage.
- Reversing: remove the key; folded apps stay folded (their data already moved).
