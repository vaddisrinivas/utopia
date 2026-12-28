# ADR 0198: Only 2.8.10 and later sync with each other

- Status: Accepted (decided by the owner, 2026-12-27: "Dude no old support needed")
- Date: 2026-12-27
- Replaces: ADR 0173, and the parts of ADR 0167 and 0168 about shares and device lists made on 2.8.7
- Related: ADR 0115, 0146, 0174

## Context
2.8.8 still read what versions before it had left in a mailbox, a folder or a share, and moved it over. That code was only for people who came from 2.8.7 or earlier.

## Decision
The version of synced content goes from 4 to 5, and a shared app's push from tag `ut6` to `ut7`.

| Route | What makes 2.8.8 and 2.8.9 stop | What this version does with theirs | With what is older |
| --- | --- | --- | --- |
| HTTP relay, Nostr, Google account | `v: 5` in the content | takes it in, writes it again as 5 | refuses |
| Folder, drives, readable or sealed | `v: 5` in `utopia.crdt.json` | the same | refuses |
| Nearby | `v: 5` | refuses, names the device | refuses, names the device |
| A shared app | tag `ut7`: they never looked at `v` there | takes it in, writes it again as `ut7` | refuses |
| The device list, orders, requests to join; the watch | nothing: unchanged | reads and writes the same form | see "Kept" |

"Refuses" means: nothing is taken in, nothing is written, the bytes stay as they are, and the app says that it was made by an older Utopia (`Past` in `crdt.ts`).

The device list and the watch keep their form. 2.8.8 and 2.8.9 take a list with a tag they don't know for a damaged one and write over it, so a higher version there would destroy it.

**Kept**, because a device on 2.8.9 can still hold it and would be shut out without it:
- `current` in `keys287.ts`: this device's own keys as 2.8.7 stored them, if no round has written them anew since.
- `found287` in `recoverynote.ts`: a recovery key printed on 2.8.7. It works on 2.8.9 until a device is removed.
- The Google file with the fixed name `utopia-sync.json`: still the file in use for a code from before 2.8.8.
- Pieces of large files named `c-<sum>.bin` (`blobs/chunks.ts`): the only copy of the file.
- The guard that drops a `vault` row: secrets never ride a sync (ADR 0108).
- A lock code stored without a salt (`lock.ts`): it is stored anew at the next right entry.
- A locked app's data sealed without the times of its changes (`openWhole` in `applock.ts`, `untimed` in `sealedmerge.ts`): so it lies there if the app was locked before 2.8.8 and not changed since.
- A locked app's conflicts sealed one by one (`openRows` in `clashseal.ts`): so they lie there while their key was out of reach.

**Gone**: the sync space from before 2.2 and its marker, content without a version or below 4, moving a share from 2.8.7 to a new code (**Move now**), the list of conflicts kept outside the store, a removal made on 2.8.7 as a question.

## Why
A refusal loses nothing: the older device keeps its edits, and older data stays where it is. One minimum means one form to test.

## Alternatives considered
- Keep reading everything older: the code this record removes, for devices nobody has.
- Raise the device list too: 2.8.8 and 2.8.9 would write over it. A `min` field inside the sealed list, checked before the list is taken for damaged, would let a later version do it.

## Consequences
- A device on 2.8.8 or 2.8.9 goes on alone until it is updated; then its edits come in. The inbox names it.
- Nearby, 2.8.8 and 2.8.9 stop but say "The other device has an older Utopia": their text names the wrong side and can't be changed.
- A relay space, Google file or folder last written before 2.8.8 is no longer read. Its device, updated straight to 2.8.10, has its own data; to sync, it needs a new sync code or an empty folder.
- The space from before 2.2 lies at another address: it isn't read, and nothing says so.
- A device that has not yet answered 2.8.9's question about a removal made on 2.8.7 counts as removed: it sends nothing, since the removed device may be a stolen one that still has the key. Its data stays, and it asks to join again; then what it had not sent arrives. If that question is still open on every device of a person, all of them count as removed and none can let another in: they need the recovery key or a new sync code (read in `asked287`, not tested).
- Questions a version up to 2.2 kept outside the store, on a device with no sync round since, are no longer shown. They stay stored.
- A list's order that 2.8.7 also stored under an empty name is no longer cleaned out. 2.8.9 does that in its first sync round; on a device that had none since, a list emptied after the update can show its old ids half a year later.
- A share last written before 2.8.8 rests. Its owner stops sharing the app and shares it again. Members can leave and keep their copy.
- A folder whose own copying hasn't delivered `utopia.crdt.json` yet can't stop an older version.
- Tests: `test/floor-raise.test.ts` and `test/dataloss/from289.test.ts`, `share289.test.ts`, `ws289.test.ts` (released code from git), `test/cut-v289-rounds.test.ts` (the first round after the update, cut off at every step), `test/corpus.test.ts` (old blobs stay). They replace `test/cut-v287*.test.ts` and `test/dataloss/*287.test.ts`.
