# ADR 0206: a locked app's questions are sealed in the sync folder too

- Status: Accepted
- Date: 2026-12-27
- Related: ADR 0143 (this replaces the part of it that writes the rows readable to a folder), ADR 0193 (what a device without the key types stays on it), ADR 0022 (no data loss)

## Context

When two devices change the same thing, both texts are kept in the merge store as a question, open or answered. ADR 0143 seals those of a locked app in the device's own file only: what goes out has them readable, inside the encryption of the sync.

A folder with "Keep files readable" has no such encryption. So both texts of any question about a locked app lay readable in `utopia.crdt.json`, for as long as the question is kept: open, and up to a year after its answer. ADR 0143 kept it that way because older devices would have written the sealed form into the app.

## Decision

`utopia.crdt.json` holds a locked app's questions in the same form as the device's own file: one row for each app, sealed under the app's key, which tells neither what they are about nor how many. It is so in every folder, readable or not, so that switching to readable files never uncovers one.

- Whether an app is locked, and with which key, is what the round's own library says, also where the lock isn't on this device yet.
- A device that has the key opens the row when it reads the folder. The engine gets the readable rows, as before.
- A device without the key passes the row on as it is.
- If a device without the key holds such a question readable, and no sealed row in the folder has it, the question stays on that device, and the inbox says that the app isn't syncing there.
- A row that holds what it held before is written again byte for byte. Sealed anew it would be another text, and devices would write the file in turns for ever.
- A readable question that an earlier version left there is replaced at the next round of a device with the key, with its texts and its answer.

With readable files, two more things of a locked app are written sealed, under the storage's own key as in a sealed folder: its media, and the copy of a file that never came whole. They are readable again once the lock is off.

What goes by relay and nearby stays as in ADR 0143. There such texts are inside the encryption of the sync, and the person's own devices that don't have the app's key can read them.

## Why

Whoever locks an app expects its text to be hidden wherever it lies, and the folder is often on somebody else's computer.

## Alternatives considered

- **Seal the rows for the relay and nearby as well.** Better still, but every road would need the opened and the sealed form side by side, and nobody outside can read them there. A later step.
- **Seal the whole file with the sync code.** Tried for ADR 0193: devices with different codes can't share a folder any more.
- **Leave the rows out of a readable folder.** A device that syncs only by the folder would never hear of the question.

## Consequences

- Version 2.8.9 doesn't know this form in a folder. All devices that share a folder need 2.8.10.
- A device without the key hears of an answer given elsewhere only once it has the key.
- A storage that keeps old versions of files (Dropbox, Google Drive, OneDrive) may still have the readable ones. Utopia can't remove those.
- Tests: `test/lock-folder.test.ts`, `test/lock-nokey.test.ts`, `test/storage-backends.test.ts`.
