---
title: Your Data, Backup and History
summary: See where your data flows, back everything up to a file, a folder, Google Drive, OneDrive or Dropbox (daily or weekly if you like), restore it, and undo changes with History.
---

# Your Data, Backup and History

Your apps and their data live on your device. This page covers three tools: **Your data & workflows** (who can read what), **Backup** (everything in one file, kept where you choose), and **History** (the last few versions of an app, so you can undo).


![Your data](img/your-data.png)

## Your data & workflows

Open **Settings → Your data**. The screen is titled "Your data".

It lists every app, as a read-only summary. For each one you can see:

- **Shares:** the lists it lets other apps read.
- **Reads:** lists it reads from other apps, and whether each is switched off.
- Whether [workflows](workflows.md) may use the app, and whether links, Shortcuts, Tasker or NFC tags may run its actions.

Tap an app to open its settings at **Permissions**. That is where the switches are: one per list it reads, **Workflows can use** and **Links can run**. Each setting has one home, so this screen never has a second copy of a switch.

Under the list you also see your workflow rules (each has a **Test** button that tests it without doing anything), your apps' schedules (each opens that app's **Notifications & background**), and the latest runs.

**Publish a list…** is at the top. It makes a read-only web page or feed. See [Publishing](publishing.md).

This screen does not edit the records themselves. To change an app's data, open the app. To add many rows at once, use [Import](importers.md). For how apps read each other, see [Sharing](sharing.md).

## Back up everything

1. Open **Settings → Backup**.
2. Under **Back up to**, choose where:
   - **This device:** a file. On the web it downloads. On a phone the share sheet opens, so you can save it to Files, Drive or send it to yourself.
   - **Your Storage folder:** whatever **Settings → Storage → A folder** uses: a folder you picked, WebDAV, Drime or Google Drive. Set that up first under [Storage](storage.md).
   - **OneDrive** or **Dropbox:** tap **Connect** and sign in. Utopia gets its own app folder there (Apps › Utopia) and sees nothing else.
3. Tap **Back up now**.

In a browser, closing the share sheet or Save dialog without saving makes no backup, and none is recorded. **Settings › Privacy › Back up, then remove everything** saves the file first, then asks before it removes the apps. The file doesn't hold [files an app keeps by name](#what-it-never-holds): Privacy says how many, on the screen and in that question.

A file is named like `utopia-backup-2026-12-08.json`. In a folder or an account each backup is named to the second, like `utopia-backup-2026-12-08-071500.json`. Utopia keeps the last 10 it wrote there. Older ones go to the trash on Google Drive, OneDrive and Dropbox; on WebDAV, Drime or a picked folder they are deleted.

Under the buttons you see "Last backup … to …", and why the last automatic one failed, if it did.

### Is the backup good?

After each backup Utopia reads it back from where it lies, opens it as a restore would, and compares it with what should be in it: every app, the entries in every list. Nothing here changes. Only a backup that passed counts as good. If something is missing, Backup names it, and the last good backup stays.

- **Battery saver or mobile data:** a backup in a folder or an account is written but not read back yet. Backup says "Not checked yet" and checks it later by itself.
- **A file you saved yourself** is out of Utopia's reach. Tap **Check a backup file** and pick it. The same button checks the second file with your photos and recordings. Nothing is imported.
- **Photos and other files:** if your apps have files that a backup doesn't hold, the backup is only good together with that second file, checked. Files left out because they are too large or not on this device are named, and don't count as a failure.
- **Encrypted:** if no key on this device opens the backup, it can't be checked, and Backup says so.

### Automatic backups

Automatic backups are **Weekly** from the start. Choose **Daily** or **Off** under **Automatically**. With **This device** chosen, each run keeps one copy inside Utopia on this device (it replaces the last one, unless a locked app would be missing from it, is checked, and is skipped past 20 MB, in a browser past 1.5 MB). Pick a folder or an account to keep 10 and to have them outside this device.

- Utopia checks while it is open: at start, when you come back to it, and every minute after.
- An Android phone also checks while Utopia is closed, now and then. An iPhone or iPad checks only while Utopia is left open in the background, not once you or the system closed it. See [background runs](background-runs.md).
- A backup that is overdue starts by itself soon after you open Utopia.
- The setting is per device. Each device backs itself up on its own schedule.
- If a run fails (you're offline, or the account needs signing in again), it tries again an hour later.
- On the web, Google Drive and a picked folder may need a tap first: open Backup and tap **Back up now** once.

### Encrypt with my sync code

Open **More** and turn on **Encrypt with my sync code** to seal the backup with a key from your sync code. Only a device with the same sync code can open it. A device you joined with sync has it. Without that code the backup can't be opened, so keep the code somewhere safe.

With [device keys](storage.md) on, the code alone is no longer enough. Such a backup opens:

- on any of your listed devices, also after you removed another one;
- anywhere else with the recovery key that was valid when the backup was made. Backup asks for it: "No key on this device opens that backup."

So make a recovery key before you rely on these backups. If you make a new one later, keep the old one: it still opens the backups made in its time.

### OneDrive and Dropbox need a client id

Each service only lets a registered app sign in. If your copy of Utopia came with a client id (brand.json `connectors.onedrive` / `connectors.dropbox`), just tap **Connect**. Otherwise register your own, free, and paste its client id:

- **OneDrive:** Microsoft Entra admin center › App registrations › New registration. Supported accounts: personal and work. Add redirect URIs: your Utopia web address plus `/oauth` as **Single-page application**, and `utopia://oauth` as **Mobile and desktop**. API permissions: Microsoft Graph › delegated › `Files.ReadWrite.AppFolder` and `offline_access`. No secret.
- **Dropbox:** dropbox.com/developers › Create app › Scoped access › **App folder**. Permissions: `files.metadata.read`, `files.content.read`, `files.content.write`. Redirect URIs: the same two. Use the **App key** as the client id. No secret.

The sign-in is kept with your other secrets on this device only. It never travels in the sync: sign in once on each device.

### What a backup holds

- Every app and its data
- The order of your apps, your pins and your home folders
- Your home layout
- Which apps you allowed
- Locked apps' data, still locked (see below)

### What it never holds

- Your sync code
- Your AI key, connected accounts, MCP servers, folder logins and AI settings. They stay on the device where you added them
- History
- Files an app keeps by name: recordings, attachments, 3D models and a phone's photos (a browser's photos are inside the data, so they are in it)

Backup and Privacy say how many are left out. There are two ways to keep them:

- Tap **Save these files too** in Backup. It saves a second file, `utopia-backup-files-2026-12-08.zip`, with up to 200 MB of them (50 MB on a phone), the smallest first, and says what stayed out. Files a locked app uses are sealed in it with your sync code; with **Encrypt with my sync code** on, all of them are. To bring them back, tap **Import a backup** and pick that file, before or after the backup itself. Automatic backups hold no files.
- Sync with a folder or a cloud under **Settings → Storage**: they lie there, and a device with your sync code gets them back.

Keep your sync code somewhere safe: a backup encrypted with it, and the data of locked apps, can't be opened without it. After a restore on a new device, add your keys and logins again. See [Lost all your devices](storage.md#lost-all-your-devices).

## Restore a backup

1. Open **Settings → Backup**.
2. Either tap **Show backups there** to list the backups in the chosen folder or account, newest first, and tap one; or tap **Import a backup** and pick a file.
3. Check the summary: "N apps (M new here) · K list items".
4. Make a backup of what you have now first; it is the surest way back. Then choose one:
   - **One app only:** under the summary, tap an app to bring back just that app, as it was when the backup was made. The version it replaces goes to its History, so you can undo it. This is how you go back to a point in time for one app: backups are dated, so pick the date first.
   - **Merge:** keeps what you have and adds what the backup has. When both have changed the same thing, yours wins.
   - **Replace:** makes this device match the backup. Other apps here are removed. It asks "Yes, replace everything" first.

### Go back to a time

Under **Backup**, **Or go back to how everything was at a time** lists the times History can take you to (a backup you picked works the same way). Tap one and the app list shows, per app, what would change before anything is applied: list items brought back, taken away and changed, with their names. Tap an app to restore just it, or **Put it all back** for every app listed.

- Nothing is lost: each app's current state goes to its History first ("Before a restore"), so one tap in History undoes it. The restore is an ordinary save, so it syncs to your other devices.
- Open conflicts stay open: a restore never settles or drops one.
- A snapshot is also kept before every data migration ("Before a data update").
- Locked apps are left out of the preview: restore them from a whole backup.
- History keeps the last 5 versions per app, so for older times use a dated backup.
- Older versions of each app are also in that app's History.

### Is my backup good?

Every backup to a folder or account is read back and opened right after it is written (a sealed one proves its key too, and each app is checked). Only then are older ones trimmed. If the check fails, Backup says so and the older backups stay. **Last verified backup {when} to {place}** shows the last one that passed. A file you export to this device can't be checked once it leaves, so it shows "Last backup".

Notes:

- Every app that is touched is saved to History first, so you can roll back.
- A backup file is treated as untrusted. Each app is checked and its signature must be intact. A backup can't swap an app for one from another publisher.
- Apps that need the camera, location or another app's data ask again when you first open them. Allowing is per device.
- An app that comes with Utopia is brought up to today's version at the next start, also after you put back an older one from a backup or from History. One you changed yourself stays as you made it.
- If your data is already in a newer form than your changed copy can read, today's version of the app takes its place. Your copy is in the app's History.
- A locked app's data stays sealed. Restoring it on another device needs the sync code that was in use when it was locked. If nothing holds the key, the data can't be opened. See [One app only](one-app.md).
- Before a backup, Utopia names the locked apps it can't open without a sync code.
- If a locked copy of an app comes in from a backup or from sync and this device doesn't have its key, the app you can read here stays as it is and Utopia says so. To sync it again, use the other device's sync code here, or turn the lock off there.
- If an app is locked and this device has no key for it, don't remove it: your entries may still be on this device.

## History and undo

Before Utopia replaces an app or its data, it keeps a copy. That includes updates, **Reset data**, a remix, an import, a restore and a sync. Utopia keeps the last 5 versions per app, on this device only. They are not in backups.

To use it:

1. Open the app's menu → **Settings** → **Data** → **History**.
2. Find the version by its reason and time ("Before an update", "Before an import"…).
3. Tap **Restore data** to bring back the data. It asks first, because it replaces what is in the app now. If the app file differed then, **Restore app and data** also restores the app.

A restore keeps what it replaces, so you can undo the undo. An app signed by a different publisher than the one you installed from can't be restored over the pinned one. See [Publisher keys](publisher-keys.md).

Many actions also show a short **Undo** message at the bottom, for example after **Remove** or **Reset data**. Both are on the app's settings page: **Data → Reset data** and **Remove**, and each asks first.

## One app's data

Everything about one app's data is under **Data** on its settings page (menu → **Settings**): sync status, conflicts, **Export a list as CSV**, **Import CSV**, **History** and **Reset data**. Whether your whole library syncs is a Utopia setting, not an app's, so that row links to **Settings → Sync**.

## Keeping data in sync

A backup is a single copy. To keep several devices in step, use sync or a folder under **Settings → Storage**. See [Storage](storage.md). Sync does not replace backups. A mistake on one device can sync to the others, and History keeps only 5 versions.

## Where it works

| Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- |
| Yes (file downloads) | Yes | Yes (share sheet) | Yes (share sheet) |

Automatic backups run while Utopia is open everywhere, on Android also while it is closed, and on iPhone and iPad also while it is left open in the background. Drime works on phones only. Google Drive sign-in follows [Storage](storage.md).

## Limits

- Automatic backups run only while Utopia is open, or when a phone wakes it in the background (iPhone and iPad: only while it was left open there). They never download a file; to this device they keep the one copy described above.
- A backup file you save to this device isn't encrypted unless you turn on **Encrypt with my sync code**: your keys and logins in it are sealed either way, your apps and data are not. A backup kept in your Storage folder, Google Drive, Drime, WebDAV, OneDrive or Dropbox is sealed with your sync code like the rest of that storage (unless **Keep files readable** is on). Keep a file somewhere private.
- OneDrive and Dropbox need a client id (above).
- History is per device and holds 5 versions.

## Recently removed

When you remove an app, Utopia keeps it, with its data and History, on this device for 30 days, however many there are. Only days on which this device was on count, so a clock that is wrong for a while deletes nothing; a device that starts with an old date each time keeps them until you delete them. When there is no room for one more copy, Utopia says so and removes nothing until you make room. Settings → Backup → **Recently removed apps** brings one back, or deletes them all for good (it asks first). Photos and other files that only those apps used go a few days later. A locked app's data stays sealed there.
