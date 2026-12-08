---
title: Your Data, Backup and History
summary: See where your data flows, back everything up to one file, restore it, and undo changes with History.
---

# Your Data, Backup and History

Your apps and their data live on your device. This page covers three tools: **Your data & workflows** (who can read what), **Backup** (everything in one file), and **History** (the last few versions of an app, so you can undo).


![Your data](img/your-data.png)

## Your data & workflows

Open **Settings → Data → Your data & workflows**. The screen is titled "Your data".

It lists every app. For each one you can see:

- **Shares:** the lists it lets other apps read.
- **Reads:** lists it reads from other apps. Each has a switch. Turn it off and the app stops reading that list. It says "not allowed yet" until you have allowed the app on its first open.
- **Links can run actions:** a switch for apps with actions that links, Shortcuts, Tasker or NFC tags can start. Off until you turn it on.
- A switch on the right for whether [workflows](workflows.md) may use the app.

Under the list you also see your workflow rules (each has a **Test** button that tests it without doing anything), your apps' schedules, and the latest runs.

**Publish a list…** is at the top. It makes a read-only web page or feed. See [Publishing](publishing.md).

This screen does not edit the records themselves. To change an app's data, open the app. To add many rows at once, use [Import](importers.md). For how apps read each other, see [Sharing](sharing.md).

## Back up everything

1. Open **Settings → Data → Backup**.
2. Tap **Export everything**.

You get one file, named like `utopia-backup-2026-12-08.json`. On the web it downloads. On a phone it opens the share sheet, so you can save it to Files, Drive or send it to yourself.

### What a backup holds

- Every app and its data
- The order of your apps, your pins and your home folders
- Your home layout
- Which apps you allowed
- Locked apps' data, still locked (see below)

### What it never holds

- Your AI key
- Your sync code
- Folder logins (WebDAV and the like), and other secrets
- History

Back up secrets separately, or sign in again after a restore.

## Restore a backup

1. Open **Settings → Data → Backup → Import**.
2. Pick the backup file.
3. Check the summary: "N apps (M new here) · K list items".
4. Choose one:
   - **Merge:** keeps what you have and adds what the backup has. When both have changed the same thing, yours wins.
   - **Replace:** makes this device match the backup. Other apps here are removed. It asks "Yes, replace everything" first.

Notes:

- Every app that is touched is saved to History first, so you can roll back.
- A backup file is treated as untrusted. Each app is checked and its signature must be intact. A backup can't swap an app for one from another publisher.
- Apps that need the camera, location or another app's data ask again when you first open them. Allowing is per device.
- A locked app's data stays sealed. Restoring it on another device needs the sync code that was in use when it was locked. If nothing holds the key, the data can't be opened. See [One app only](one-app.md).

## History and undo

Before Utopia replaces an app or its data, it keeps a copy. That includes updates, **Reset data**, a remix, an import, a restore and a sync. Utopia keeps the last 5 versions per app, on this device only. They are not in backups.

To use it:

1. Open the app's menu → **History**.
2. Find the version by its reason and time ("Before an update", "Before an import"…).
3. Tap **Restore data** to bring back the data. If the app file differed then, **Restore app and data** also restores the app.

A restore keeps what it replaces, so you can undo the undo. An app signed by a different publisher than the one you installed from can't be restored over the pinned one. See [Publisher keys](publisher-keys.md).

Many actions also show a short **Undo** message at the bottom, for example after **Remove** or **Reset data**.

## Keeping data in sync

A backup is a single copy. To keep several devices in step, use sync or a folder under **Settings → Storage**. See [Storage](storage.md). Sync does not replace backups. A mistake on one device can sync to the others, and History keeps only 5 versions.

## Where it works

| Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- |
| Yes (file downloads) | Yes | Yes (share sheet) | Yes (share sheet) |

## Limits

- Backups are manual. There is no schedule.
- A backup file isn't encrypted. Keep it somewhere private.
- History is per device and holds 5 versions.
