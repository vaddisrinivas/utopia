# ADR 0143: Conflicts from before a lock are sealed in this device's file only

- Status: Accepted by the front desk 2026-12-22
- Date: 2026-12-22
- Related: ADR 0022, ADR 0108; ADR 0206 seals these rows in the sync folder too

## Context
When two devices change the same field, both versions are kept as a row in the sync store until a person chooses. If the app is locked later, its data is sealed, but rows from before the lock kept both versions readable in the store's file on the device. The row also syncs: every device holds the same row under the same stamps, and older versions of Utopia read its text as it is.

## Decision
The versions in such a row are sealed under the app's own key where they lie in the file `utopia:crdt`, and nowhere else.

- A sealed text carries the mark `$clash: 1`. Text without the mark is read as before, so a file from an older version needs no conversion.
- The row keeps its stamps and hashes, which stay those of the readable text. The sync engine always gets the readable text, so what is sent, merged and compared does not change.
- The value a settled conflict replaced is sealed too. The app, the place of the field, the times and the devices stay readable: the inbox and the sync state need them.
- When a row's key is out of reach (the web without its sync code, a Keychain that does not answer), the row sits out that round. It is not sent, it is not announced again, and it goes back into the file at the next write. If the other side holds the row, theirs is sent on.
- Rows are sealed when the lock is turned on, when a lock arrives from another device, at each sync round and when the app is opened. With the lock off, the next round stores them readable again.

## Why
Sealing the row itself, for all devices, would give the same stamp two different texts, and an older version would write the sealed text into the field when the person chooses it.

## Alternatives considered
- A new row format that syncs: every older device would have to be refused.
- Dropping the rows when the lock is turned on: a person's other version would be lost.
- A separate file for these rows: two files to keep in step, for the same result.

## Consequences
- Going back to an older version on the same device shows such a conflict sealed until this version runs again. The rows on the other devices are not affected.
- The names of the fields in conflict stay readable on the device.
