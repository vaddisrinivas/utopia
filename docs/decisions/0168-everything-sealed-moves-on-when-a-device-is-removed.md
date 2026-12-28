# ADR 0168: Everything sealed moves on when a device is removed

- Status: Accepted, decided by the front desk 2026-12-23, under the owner's delegation
- Date: 2026-12-23
- Related: ADR 0005, 0108, 0116, 0123, 0141, 0143, 0145, 0147, 0173

Line numbers are from fbac6e50c, before the change. "Code" is the sync code; "content key" is the random key of the device list, replaced at each removal.

## Context
known-limits says storage, backups and app locks still use the code's key. The code says otherwise for two of them: since 2.8.7 a **new write** to storage and a **new sealed backup** already use the content key. What is left is old files, app locks, and keys that get forgotten.

| What | Where | Sealed today with | Who can open it |
|---|---|---|---|
| Library files in a folder or cloud (index, apps, data, merge content) | `sync/sealed.ts:24,53`, keys from `sync/devicesync.ts:40-44` | content key when written; a file that did not change keeps its earlier key (`sync/folder.ts:89`) | unchanged files: a removed device; from before device keys: anyone with the code |
| Media files in that folder (`f-…`) | `sync/folder.ts:142`, `sealed.ts:54` | the key of the day they were sent; never sent again | same |
| Backups in a folder or cloud | outer `device/backups.ts:93`, inner `device/backup.ts:49-56` | the key of the day they were made | same |
| Backup kept on this device, exported sealed backup | `device/backup.ts:56`, `backups.ts:35` | content key of the day; a file from before `k: 2`: code (PBKDF2) | same |
| Sealed media of sync (`u-…`) and its large pieces | `sync/blobs.ts:20`, `blobs/chunks.ts:34`, `device/device.ts:835-837` | new: content key. Sent before device keys, or by any 2.8.7 device: code | same; 2.8.7's shared pieces are never removed (ADR 0147) |
| An app lock's key, in sync, folder index, backups, Recently removed | `sync/applock.ts:58-66,113,179,223` | **always the code** (PBKDF2, `session/sync.ts:22`) | anyone with the code who can read the place. Inside sync and sealed storage that is only your devices; in a readable folder or an unsealed backup it is anyone with the code |
| The app's own lock key | `applock.ts:278` | never changes | a removed device had it |
| Device list, join requests | `sync/devicekeys.ts:52` | code, on purpose: a new device must find them | the code; the content key in them is wrapped per device |
| Relay copy from before device keys | `session/sync.ts:48-54`, `devicekeys.ts:410` | code; overwritten once when device keys are turned on | whoever copied it before |
| Relay copy, nearby, live sync | `session/sync.ts:48`, `device.ts:862` | content key | your devices |
| Job mailbox name; passkey copy of the code (Google) | `sync/jobs.ts:17`; `sync/google.ts:29` | name from the code, letters sealed per device; the passkey | unchanged by this record |
| Shared apps, share codes, live play | `device.ts:961`, ADR 0116, 0122, 0126 | codes of their own | unchanged by this record |

**Files became unopenable before this record (shown by a test that failed, `test/keys-after-removal.test.ts`):**
1. After nine removals: only eight earlier keys are kept (`devicekeys.ts:74,131,291`).
2. On a device that was removed or left: its key is dropped (`devicekeys.ts:242,106`), so it can't open its own sealed backups.
3. After changing the sync code: the whole key state is dropped (`devicekeys.ts:208`).

## Decision
**1. No key is ever forgotten.** This comes first; nothing is re-sealed before it is in.
- Each device keeps every content key it held, with its code, in its own secret store. The list only grows and is written before a key is replaced or dropped.
- The device list carries all earlier keys sealed under the current one, in `hist`, under its MAC. A list 2.8.7 left names eight at most and gets the rest at the next round. A device away for more than eight removals can follow.
- The recovery notes carry the earlier keys too.
- A device that is erased loses its list (`eraseKeys` in `sync/devicesync.ts`). That is the only way a key goes.

**2. What moves to which key.** Labels and seals stay as they are; no new cipher, no new tag.

| What | Moves to |
|---|---|
| Library files, folder media, backups (outer and inner seal) | current content key, labels `utopia/storage/v1` and `utopia/backup/v2` as now |
| Sync media | current content key; its name changes with the key, as now |
| App locks | wrapped by HKDF(content key, `utopia/lock/v2`). `s` already names the wrapping key, so a record says which one it needs |
| The app's own lock key | HKDF(content key, old app key, app id): every device gets the same new key without asking the others, a removed one can't. Used from the next save on. Old data is not rewritten, so no edit is overtaken and no conflict appears; the old key stays in the key ring |

**3. How the key travels.** To your devices: in the device list, wrapped for each, as today. Into storage and sealed backups: beside the sealed content goes the recovery note (code, current and earlier keys), sealed to the recovery key's public half. With that key a folder or one backup file opens even if the relay lost everything.

**4. Re-sealing** deletes no sealed file before its new copy has been read back and opened. It runs after a finished sync round, a few files at a time, and goes on where it stopped. A file is looked at only once per key.
- *Library files*: the normal folder round also writes those that opened under an earlier key. Every device holds their content.
- When: at the start of a folder round, five files a round, and after each backup (a storage may hold only backups). The same for every storage (folder, Drive, Drime, WebDAV, connectors, OneDrive, Dropbox).
- *Folder media and backups* (perhaps the only copy): write the new bytes to `.moving-<device>-<name>`, read back, open and compare; only then write the file itself, read back, open and compare; only then remove the `.moving` copy.
- *Sync media*: the new file has a new name. Write, read back, compare, then remove the old one. Large files go piece by piece, list last. The pieces 2.8.7 shared between files stay under their old key: nobody can tell which file still needs one.

| What goes wrong | What happens |
|---|---|
| Stopped anywhere | The old file or a checked copy opens. The next run finishes from the copy |
| Disk or storage full | The step fails before the old file is touched, or the checked copy stays. Said once, tried later |
| Two devices at once | Each has its own `.moving` copy with the same content; the last write is as good as the first |
| A device is offline | It holds its data. Files it writes meanwhile under its older key are read and re-sealed later |
| Off for months | It follows the device list first. Until then storage it can't open stops its folder round before anything is written; the message says to sync with the relay |
| Another removal meanwhile | The run starts again with the newer key; every key before it still opens |
| A file no key opens | Left as it is, and named in Settings › Storage |

**5. Old backups always open.** Reading tries the current key, all earlier ones, the code's key and the 2.6.0 forms. Files you exported can't be reached and keep their key.

**6. Getting everything back**

| You have | Result |
|---|---|
| Sync code, device keys never turned on | Everything, as today. Nothing in this record applies |
| Sync code and one working device | Everything, after approving the new device |
| Recovery key (with relay, storage or a backup file) | Everything |
| Only the sync code, device keys on | Only what is still under the code. This is already so in 2.8.7 and the guide does not say it: a removed device has the code too, so nobody can tell the two apart |

So backups are re-sealed only once a recovery key exists. Turning device keys on and removing a device ask you to make one. Until one exists, Devices and Backup say "If you lose all your devices, the sync code alone doesn't bring everything back"; the guide says it too.

**7. Coming from 2.8.7.** 2.8.8 syncs only with 2.8.8 or later (ADR 0173), so nothing waits for an older device: locks and sync media move at once. What 2.8.7 left on disk, in storage and on the relay opens: files under any earlier key or the code's, locks wrapped by the code, a device list and recovery notes without the earlier keys, old backups.

**8. What a removed device can open.** With the code: what it already has, and earlier copies it can still get. Copies it already has stay readable, for good. The same goes for old versions and trash that Drive, Dropbox or OneDrive keep, until the service deletes them. It can't open what is written or re-sealed after the removal reached the writing device. If it still has the login to your storage it can delete files or put old ones back: change that login. With **Keep files readable** on, its changes there can't be told from yours and are taken; Devices says so. Google sync has no device list, so there the code stays the key.

**9. Changes nobody vouches for are held.** After a removal, everything in storage that this device has not seen and that comes under an ended key or without a seal is held, whatever time it carries (the writer sets that). Seen means: the same value, or made no later than the last change this device has from the same author.
- It is kept on this device before the file is written over; if there is no room for it, the round stops. Sync goes on, nothing expires, nothing is dropped by itself. What one of your own devices sends again under the current key leaves the hold.
- Devices shows it grouped by the device the file claims, says that the name is only claimed, lets you look inside, and asks once per group: take or drop. Taking merges it as any sync does, so a clash is a conflict to settle.
- Deletion floors and device rows in such a file are ignored: a planted one could delete, or claim that a change was seen. A file that can't be read holds no change.
- The first round after an update from 2.8.7, and after turning **Keep files readable** off, takes in what is there: your own devices wrote it that way. A store that is new to this device is watched from the start.
- A listed device with **Keep files readable** on is not held: its index carries `vouch`, an HMAC of the index under a key made from the current content key, and the index names the hash of every file. A removed device can't make one; an old index put back only vouches for what was there before. A readable file the index names otherwise counts as an upload on its way for ten minutes and is held after that, so a planted file can't stop sync for good.
- A listed device that wrote before it learned of the removal is held until its next round, which sends the same changes under the current key.
- An index nobody vouches for deletes nothing.
- Removing a device says to change the storage password: the login still lets it delete files or put changes there.

**10. A round that never finished locks nobody out.** A device can stop in the middle of a folder round and never come back. A file that isn't whole, or isn't the one the index names, is an upload on its way for ten minutes unchanged; after that it counts as left behind.
- The merge's file decides. What the other files have beyond it is held (9) and named as an unfinished upload. If the merge's file itself is lost, the readable files go in: as edits on a device that knew the folder, filled in on a new one.
- A file that isn't whole is kept beside itself as `<name>.<hash>.unfinished` before it is written again. No round reads that name; you can delete it.
- A folder sealed with another code is never taken for this: something in it must open first. A storage that can't be read says nothing about its files.

**11. Who is on the list is never decided by a formula.**
- The list is two sets that only grow: who was let in and who was removed, each signed by the device that did it. The same sets give the same list in any order. The content key belongs to the set of removals followed.
- A removal made elsewhere is a question on every device: "Mac removed Phone on 23 December. Was that you?" From then on the device sends nothing, to the relay, to storage or nearby, until its person answers. Its changes stay.
- Removed is out for good, whatever note names it. Whoever would fall off by following counts as removed, named or not. Whom the removed one let in falls with it, unless the person kept them.
- What anyone signs about another device adds it or ends it, and changes nothing else of it: the name, the signing key and who let it in stay as each device first learned them.
- The way back from any wrong answer is Join again: a new device key, let in by another device.
- The recovery key lets one new device in and has no rank. It ends with a device that made it or had it typed in.
- Price: one tap on each other device per removal, and sync there waits for it.
- Considered: the smaller hash or the older device wins (a thief can choose hashes and dates), a majority (most people have two devices), the recovery key decides (a device that was away can't know that it ended).

### When somebody else may have had the device open
While it is on the list it is the person, so removing it is not enough: it could have changed what the other devices think the list is. The person starts over (`packages/device/startOver.ts`).
1. Each kept device first keeps a copy of its library, reads it back and compares it. Nothing starts without it, and it stays until everything is through.
2. The device is removed, then the first device makes a new sync code, a new list and a new recovery key. In this order, because the others stop and ask when they hear of the removal.
3. All addresses for notifications are dropped, as nothing says which device one belongs to.
4. Every other kept device takes the code and starts from what lies at the new place. Changes it noted as its own and never sent come in. Everything else the others lack is held and shown, because the lost device may have written it.
This is one way for a relay, Nostr, a Google account and a folder, with device keys on or off. Google, a folder and device keys off have no list, so no device can be removed there and losing one leads straight here. The person ticks the devices off, as nothing can report them, and step 4 is all that keeps out what the lost device wrote.
- Google: each code has its own file, so the new one lies beside the old, which stays readable. The lost device may still be signed in. It can't read the new file, but it can delete or replace it: then sync stops, says so, and starting over again goes on. The old code's copy under a passkey goes, and no new one is made, because passkeys sync to the lost device too.
- A folder: the person chooses a new, empty one. The first device fetches the pictures that lie only in the old one before it takes the code.
- The keys of the code that is left are kept on the device, so its files and pictures still open.
- Any device that has synced before and takes another code goes through step 4, also when nothing was lost: it can't tell the difference.
Which step is next, and which devices are missing, is saved and stays named until the end. Until a device has taken the new code, the lost one can read what it sends if the relay hides the removal.

**12. An app's sealed data and the record of its lock travel together** (added 2026-12-27). The record names the key; the ring entry `<app>#<key>` is that key.

| Data | Record | Key on this device | |
|---|---|---|---|
| sealed | there | yes | Locked. |
| sealed | there | no | It waits: the data stays as it came, and the app says that its key isn't here. |
| plain | none | an earlier one, in the ring | The lock is off. |
| sealed | **none** | either | **Must never arise.** It did where a lock-off lost against data sealed on another device: the data stayed, but the lock-off had deleted the record and the ring entry. The merge now writes both again just above the deletion, from a side that still has them (`keyStays`, `crdt.ts`). With no record on either side it writes an empty one, which names no key: a ring entry is wrapped anew after a removal, so it looks current though the removed device has that key. Without the entry nothing is written. |
| sealed with one key | names a newer one | either | Right after a removal (2): the next save uses the newer key. |
| sealed with one key | **names one that no other device has** | either | **Must never arise.** What is typed next could be opened nowhere else. An empty record is filled from the key that sealed the data, moved on where a device was removed (`named`, `applock.ts`), never from another key this device still has. Without that key it stays empty. |

## Why
The content key, its distribution and the tolerant reading exist. What was missing is keeping keys, moving old files safely, and locks.

## Alternatives considered
- A tag that names the key: a second form to read for good. Trying keys costs one check each.
- Re-encrypt locked data at once: it would look like a newer edit than one an offline device still has to send.
- One fixed file key wrapped by the content key: fewer rewrites, but a removed device keeps that key.
- Keep backups under the code: easier to recover, and open to the removed device.
- MLS or age: they solve who gets a key (done, ADR 0116) or a file format (a new dependency, and old files still need today's).

## Consequences
- After a removal, storage traffic of up to twice the size of the media and backups, once.
- Backward compatibility: 2.8.8 reads what earlier versions left; an earlier version does not read what 2.8.8 writes (ADR 0173).
- known-limits, the threat model, storage and backup guides change with the code.
