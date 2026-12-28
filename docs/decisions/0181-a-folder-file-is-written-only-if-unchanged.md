# ADR 0181: a folder's file is written only if nobody changed it since it was read

- Status: Accepted
- Date: 2026-12-27
- Related: ADR 0170, 0176, 0177

## Context

A sync round looks at a file once more just before it writes it (`untouched` in `packages/sync/folder.ts`). What another program saves between that look and the write is written over. `test/attack3-folder.test.ts` holds the case as a known limit. A look can't close the gap: only the place that does the write can check and write as one step.

## Decision

- The WebDAV store keeps the text and the `ETag` of each file it reads. A round looks at a file just before it writes it, so that is the text it has checked. The write sends the tag as `If-Match`.
- On 412, any other error (501: the server knows no `If-Match`), or when no answer comes, the store reads the file again. Another text: it writes nothing and throws `Busy`. The round then starts again from what is there, or ends quietly and the next one takes the change in. The same text: the server or a proxy alters its tags or knows no check, so the file is written without the check, as before.
- No `ETag`, or a weak one: as before.
- Nothing that is saved or sent changes, and `Store` keeps its shape.
- All other stores stay as they are. OneDrive (`if-match`) and Dropbox (mode `update` with a `rev`) have such a check and can follow. The Mac's folder can only make the gap smaller, in native code. For Google Drive, a phone's or browser's folder and Drime no check is known.

## Why

HTTP has this check for exactly this case, and the round already has the answer to a refusal. No new file, lock or format is needed.

## Alternatives considered

- A lock file in the folder: other programs don't look at it, and one left behind stops sync.
- Writing beside the file and renaming: on phones and WebDAV a move deletes the target first, which looks like a deletion.
- Reading again after the write: what was there is already gone.

## Consequences

- The gap closes only where the server honours the check. A server may ignore `If-Match`; then it is as today. Which of the servers people use honour it was not tested for this record.
- The known limit stays for the stores without a check (`test/attack3-folder.test.ts`).
