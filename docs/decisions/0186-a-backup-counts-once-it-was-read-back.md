# ADR 0186: a backup counts as good once it was read back and compared

- Status: Accepted
- Date: 2026-12-27
- Related: ADR 0104, 0168, 0180

## Context

A backup in a folder or an account was read back and opened, but nothing compared it with what was meant to go in. An app or a list that was missing from it went unseen. A file saved through the share sheet was never looked at again. And there was only one record, `last`, so a new backup nobody had checked took the place of the last one known to be good.

## Decision

- After a backup is written it is read from where it lies, opened by `parseBackup`'s own code, and compared: every app's file, the rows of every list, a hash of each app's entries and lock (with its earlier keys), the order of the apps and the home folders. It happens in memory. Nothing of it reaches the library, History or the question for a recovery key.
- What it is compared with is read from this device's storage, not from the backup being made: the app list and every stored app file and entries, without a managed workspace's apps. An app removed lately whose entries are still there is not asked for. An app whose file or entries can't be read here, or a listed one whose file is gone, makes the backup a failed one that names it. Such a backup is still written, because it holds the other apps, and the next try waits for the next period, so that it doesn't leave a file every hour.
- A locked app that the backup can't give back, or one left out because its lock is half done, is named, and the backup isn't good. This device's own single copy is never replaced by such a backup while it is a whole one: the run fails and names the app.
- Only a backup that passed becomes the last good one, and only then do older ones go, never the last good one. One that failed goes the way of one cut off halfway: it is not listed, and is removed once the next is whole.
- The file is written before anything is worked out for its check, and in the background the check waits for no timer: Android stops them there. The one copy on this device is checked before it takes the old one's place.
- The check is noted when it begins. If Utopia was closed or ran out of memory before it ended, that backup isn't good, says so, and the next one waits for its day.
- A backup by hand and an automatic one run one after the other.
- A full device says nothing about a backup. The error "Storage is full" is let through, a backup that waited still waits, and the last good one stays.
- With battery saver on, or on mobile data or a link that saves data, a backup in a folder or an account is written but not read back. It is "not checked yet", removes nothing, and is checked by the schedule's own tick once that ends. Utopia can't tell a folder on the device from one in a cloud, so any folder waits.
- A file that went out through the share sheet or a download is out of reach. It stays "not checked yet" until the person picks it with **Check a backup file**. A copy of it that is cut short is said to be so, and it still waits for the whole one. Any other backup picked there is opened and said to be compared with nothing; a copy of one that lies in a folder settles nothing about the one in the folder. The ZIP of ADR 0180 is checked there too: each file against the hash in its name, and which files the apps name now are not in it. Checking takes nothing in.
- A backup whose data names files is good only together with that ZIP. Without one, or with one that is damaged or lacks a file, it isn't. A ZIP that passed counts until a newer one passes. A file left out because it is too large, isn't on this device or is damaged here, or belongs to a locked app the backup can't give back is named as left out and is no failure. The ZIP itself says which it left out (`left-out.json`, ADR 0180); a file that is neither in it nor named there is missing.
- A backup that no key here opens can't be checked. It says so, doesn't count as good, and isn't removed.

What is saved is the device's own plan (`utopia:autoBackup`), which never leaves it. It gets these optional fields:

| Field | Holds |
| --- | --- |
| `good` | when, where and which file passed last, with its files |
| `bad` | the same for one that failed after that, with the reason; `shut` when no key opened it |
| `want` | only while a backup waits for its check: for each app two hashes and the number of rows in each list, the order and the home folders |
| `out` | the locked apps the newest backup can't give back, and those left out of it |
| `trying` | when, where and which file, only while its check runs |
| `need` | the names of the files the newest backup names |
| `zip` | when the ZIP was last saved or checked, the files it covers, those left out, and what was wrong with it |

The backup file doesn't change.

## Why

The numbers must come from what the device holds, not from the backup, or a loss while it was made would go unseen. They are kept only until the check, because the data may have changed by then.

## Alternatives considered

- The expected numbers inside the backup file: a new version of the format, and a backup would vouch for itself.
- A hash of the whole file: small, but it can't say what is missing, and it is wrong once the seal is renewed (ADR 0168).
- A restore into a second library: twice the data in storage, and one mistake away from the real one.

## Consequences

- Automatic backups hold no files (ADR 0180). Someone with new photos sees that these are in no ZIP until they save and check one.
- 2.8.9 and older read the plan as before and keep the new fields. In a plan they wrote, a `last` that says `verified` counts as good; its file is the last one this device wrote.
- Apps are opened and compared one at a time, so the screen stays usable. The file is still one JSON text, read and parsed as a whole, as a restore does: the check needs no more memory than a restore, and no less.
- An app that today's check refuses counts as there when its entries are: a restore sets it aside and says so.
