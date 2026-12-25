# ADR 0170: The Mac app syncs into a folder the person chooses

- Status: Accepted (2026-12-23, by the 2.8.8 session: it adds a way in and changes no format, no merge rule and no right; undoing it means removing one op)
- Date: 2026-12-23
- Related: ADR 0007, ADR 0059

## Context
Folder sync works in Chrome, Edge and on phones: `packages/sync/folder.ts` merges through a small `Store` (list, read, write, remove by file name). The Mac app's web view cannot open folders, and the bridge only named the ops as not built. The app is not sandboxed (`desktop/mac/Utopia.entitlements` has no `com.apple.security.app-sandbox`).

## Decision
The Mac shell gets one op file, `desktop/mac/ops/Folder.swift`, and the page a `Store` over it (`packages/sync/macFolder.ts`). The merge code does not change.

- The person picks the folder in the system open panel. The shell keeps the plain path, the folder's file number (on local disks) and the disk's id. The page never sends a path: an op takes one file name.
- Every call opens the folder again and checks it is the same one. A folder that is gone, moved, on a disk that is not connected or replaced by another is an error. The shell never makes the folder.
- Files are opened relative to the folder without following links. A write goes to a new hidden file and is renamed over the old one.
- Only names Utopia itself makes can be written or removed. Anything else in the folder is left alone.
- A file iCloud has not downloaded is an error (the download is asked for), never a missing file.

## Why
A path the page cannot choose and names that cannot leave the folder keep a fault in the page or in an app from reaching the rest of the disk.

## Alternatives considered
- A security-scoped bookmark: needed only in a sandbox. A plain bookmark would follow a moved folder and write there without a word.
- The web view's folder picker: WKWebView has none.

## Consequences
- A moved or renamed folder has to be chosen again.
- Whether macOS asks again after a rebuild of an unsigned app, for a folder in Documents, Desktop or Downloads, is not verified.
