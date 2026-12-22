# Data-loss tests

Back to the [maintainer guide](index.md). The rule: **no data loss, ever**. Every edit ever made is either the current value or a kept, unresolved conflict; every destructive step leaves a way back. `npm run test:dataloss` runs this suite (and the conflict tests it builds on). CI runs it before `npm test` and a failure blocks the build. A real loss found is a bug: fix it and keep the test that found it.

Files: `test/dataloss/*.test.ts` (shared setup: `env.ts`, a `localStorage` that can fail or die at any write), plus `test/crdtNoLoss.test.ts`, `test/conflicts.test.ts`, `test/crdtCompact.test.ts`, `test/crdtProps.test.ts`, `test/crdt.test.ts`.

## Scenarios

| # | Scenario | Test (file → name) |
| --- | --- | --- |
| 1 | Jepsen-style model: N devices, random edits and deletes, offline gaps, wrong clocks, compaction, checked against "nothing is ever lost" | `model.test.ts` → "3 devices, random schedule, faults and clocks"; "5 devices, longer schedules"; `crdtNoLoss.test.ts` → "every version that no one replaced knowingly…" |
| 1 | Clock behind or ahead | `model.test.ts` → "a device whose clock runs behind cannot silently lose an edit…" |
| 1 | Compaction never drops an open conflict | `crdtNoLoss.test.ts` → "an open conflict outlives years of compaction…"; `crdtCompact.test.ts` → "an open conflict is never dropped…" |
| 2 | Power cut at every write of: save, app update, backup replace, backup merge, restore from History, a sync round, settling a conflict, a migration | `crash.test.ts` → "<operation>: power cut at every write"; `upgrade.test.ts` → "power cut at every write of the migrated save" |
| 3 | Disk full (quota) at every write of the same operations | `crash.test.ts` → "<operation>: disk full at every write" |
| 3 | Permission denied; truncated or corrupt stored value; corrupt sync store; truncated or wrong-shape backup | `crash.test.ts` → "storage faults give an error or a banner and leave the original" |
| 4 | Relay down, refused, timed out, truncated or garbled response, another code's blob, endless 409 | `model.test.ts` → "network faults on a single round" |
| 4 | Relay that replays an old copy, serves a stale one, repeats a read, drops a write and says yes, fails a write | `model.test.ts` → model faults `stale`, `dupGet`, `dropPut`, `failPut`, `failGet`; "a hostile relay that replays an old blob is refused"; "a blob sealed for another revision does not open" |
| 5 | Blobs from each earlier format (ut1 to ut4), old snapshot, v2 content, the old conflict list | `upgrade.test.ts` → "older data opens in this build" |
| 5 | Failed migration leaves data as it was; cut off mid-migration | `migrations.test.ts`; `upgrade.test.ts` |
| 6 | Remove (Undo, then Recently removed for 30 days), Reset data, revoke, restore from History, backup trimming | `destructive.test.ts` → "destructive actions" |
| 7 | An edit while a sync round is in flight; a nearby round during a relay round; rounds started together; a second tab | `concurrency.test.ts` |
| 8 | Export then import: replace, merge into itself, merge into changed data (every difference kept), cut-off import | `destructive.test.ts` → "export then import" |
| 9 | Locked apps: both sealed versions kept whole, shut, unlocked, wrong key, identical re-seals, never sent to an AI | `locked.test.ts`; `conflicts.test.ts` |

## Real losses this suite found (each fixed, test kept)

- An edit made on a device whose clock ran behind lost to the value it replaced: edits are now stamped after the value they replace (`edit` in `crdt.ts`).
- A clash with a cell held back for clock skew was never recorded once this device had sent its own side on: clashes are found against everything sent, before hold-back.
- A cell removed by a compaction floor was dropped silently unless edited since the last sync: its value is now kept as a conflict first.
- A relay that said yes to a write and kept nothing was believed: `syncCrdt` now reads back and refuses.
- An edit saved while a sync round was in flight was undone when the round applied its merge: the round now folds in edits made since it began (`crdtCommit`).
- Merging a backup recorded no conflicts (it compared the wrong shape): fixed.
- Removing an app was permanent after its few seconds of Undo: removed apps are now kept 30 days on the device (Settings → Backup → Recently removed).

## 2.8.7 findings (`fixdata*.test.ts`)

- Reset data is stored as `{}` (read as no data), so it reaches other devices and the folder.
- A locked app's sealed data edited on a device that hadn't seen the lock keeps those edits as `$edits`, opened over the data and sealed in at the next unlock. Until then they are not sealed.
- Folder, cloud and encrypted backup files are read with the current, earlier or code-only key; written with the current one.

## Known gaps (not yet covered)

- Fault points are at the `localStorage` layer, which every library write goes through. Media files, the folder store, a storage move and a key re-seal are not yet injected separately; their tests belong beside `crash.test.ts` when those paths gain journals.
- A multi-app operation (replace from a backup) is atomic per app, not across apps: a power cut can leave some apps new and some old. Each replaced app is in History first. A cross-app journal is a follow-up.
- Golden blobs from N2's corpus: not landed yet; `upgrade.test.ts` builds each format itself.
- Two real browser tabs are simulated (one `localStorage`, interleaved calls); a Playwright two-tab run is not in this suite.
- Export has no loss-report sidecar; the test asserts that a merge keeps every difference as a conflict instead.
- Shared apps' conflicts are not listed on this device yet.
