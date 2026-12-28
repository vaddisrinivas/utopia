# ADR 0180: a backup's photos and recordings go in a second file beside it

- Status: Accepted
- Date: 2026-12-27
- Related: ADR 0108, 0168, 0173

## Context

A backup is one JSON file with every app and its data. Photos on a phone, recordings, attachments and 3D models are files of their own, and the data only names them (`f-<app>-<hash>.<ext>`). The backup said how many it left out, and the only way to keep them was to sync with a folder or a cloud.

## Decision

- The backup file stays exactly as it is, so 2.8.8 and later, and older ones, read it as before.
- Settings → Backup offers **Save these files too** when the data names files. It writes `utopia-backup-files-<date>.zip`: a plain ZIP, stored without compression, with each file under the name the data gives it.
- A file named by a locked app, or any file when **Encrypt with my sync code** is on, is sealed first and gets `.sealed` after its name. The seal is the one files in your storage already have (`blobs.ts`), under the key of files made from the sync code. A file is never written readable when a locked app names it, also when another app names it too. A locked app that the backup itself can't give back (no sync code) has its files left out.
- An app whose lock was cut off halfway is not in the backup. Its files stay out too, also when an open app names them.
- A sync code is made only when a file has to be sealed, never by looking or by importing.
- At most 200 MB go in, 50 MB on a phone, the smallest files first. Files are read, checked, sealed and written one at a time, so that no more than one is in memory. What is left out is said by kind and by app, with the limit, and `left-out.json` in the ZIP names each such file with why: `large`, `gone` (not on this device), `damaged` or `locked`.
- **Import** takes either file, in any order. Every file is checked against the hash in its name before it is kept; one that doesn't match, or that no key here opens, is not taken and is counted in the message. A file already here is not touched. One whose app isn't here yet is kept for 30 days on which the device is used, as what was removed is.

## Why

A second file needs no new version of the backup format. ZIP is a standard that every system opens, and fflate, which the app ships already, writes and reads it.

## Alternatives considered

- The files inside the JSON as base64: a third larger, one string in memory, and an older Utopia would have to read past it.
- One ZIP that holds the backup too: 2.8.8 can't import it.
- A new sealed container: more code, and the storage's own seal does the same.

## Consequences

- Automatic backups still hold no files: they would send all of them each time. A sync folder or cloud sends each file once.
- A phone's file over 25 MB has no hash in its name and is not named in the count: it stays on that phone, as before.
- Utopia 2.8.9 and older can't import the ZIP. A person can still open it anywhere and see the files that aren't sealed.
