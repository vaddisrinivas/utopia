---
title: Storage
summary: Keep your apps on this device, in a folder, in Google Drive or Drime, or synced by your own relay.
---

# Storage

By default everything stays on the device you are using. In Settings → Storage you can also keep a copy in a folder, or sync several devices. You pick one place at a time. Choosing a new one steps the old one aside.

Settings → Storage shows **In use now** and when it last synced.


![Settings → Storage](img/settings-storage.png)

## This device only

Nothing is copied anywhere else. This is the default.

- Phones keep your data on the device until you delete the app.
- A web browser may delete its storage when space runs low. Settings → Storage shows **Browser storage**: whether the browser promises to keep it, and how much room it uses.

For a safety copy, use Settings → Backup: **Export everything** makes one file. Your AI key, sync code and folder logins are never in it.

## A folder

Choose **A folder**. Every app and its data becomes a plain file in a folder. Anything that syncs a folder can carry it to your other devices: iCloud, Dropbox, OneDrive, Google Drive for desktop, Syncthing. Pick the same folder on each device.

Tap **Choose folder**, then **Sync** to sync now. The link button forgets the folder.

Files in a folder are plain, readable files. They are not encrypted. A locked app's data is the exception: it is sealed.

- **Web**: **Choose folder** opens a real folder. This needs Chrome or Edge. Other browsers say they cannot open folders.
- **Mac app**: choosing a folder is not built yet. Use WebDAV or the relay.
- **iPhone, iPad**: pick a folder from Files (iCloud, Drive, OneDrive, Dropbox).
- **Android**: pick any folder.

## Google Drive

On the web, tap **Connect Google Drive**. Utopia makes one folder named Utopia and sees only the files it made there. Nothing else in your Drive.

- Web only. On phones and in the Mac app, Drive sign-in is not built yet. On phones, pick a folder that Drive syncs instead.
- The button is off until the build has a Google client id. If it is off, Settings says so.
- The sign-in lasts about an hour. After a reload, Sync may show Google's window again.

## Drime

Phones only. Paste a Drime access token (in Drime: Account settings → Developers) and tap **Connect Drime**. Utopia checks the token first and keeps its files in a folder named Utopia.

Drime refuses browsers, so this does not work on the web or in the Mac app. The token stays on the device with your other secrets.

## WebDAV

Under **A folder**, enter a WebDAV address, such as one made by rclone or Nextcloud: `https://user:pass@host/Utopia/`. Utopia keeps the password in the secure store, not in the folder.

## Sync between devices (relay)

Tap **Advanced**, then **Encrypted relay**. You need a relay you run (`scripts/relay.mts`). Enter its address and a sync code, and tap **Sync now**.

- Use the same code on every device. Tap **New** to make one.
- To add a device fast, tap **Pair** on one and **Scan to pair** on the other.
- Edits made on two devices are merged. Both survive.

What the relay sees: a random space ID, a revision number, and ciphertext. Your sync code makes the key on your device. The relay never has it.

Your relay can also forward some connector calls. That path is not encrypted: see [Connectors](connectors.md).

## What is encrypted

| Where | Encrypted? |
| --- | --- |
| This device only | Protected by the device or browser |
| Folder, Google Drive, Drime, WebDAV | No: plain files you can read |
| Relay | Yes, end to end |
| Secrets (AI key, sync code, logins, tokens) | Kept in the Keychain or Keystore on phones; encrypted in the browser on web. Never in a folder, backup or snapshot |

## Where it works

| Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- |
| Yes: device, folder (Chrome/Edge), Drive, WebDAV, relay. No Drime | Yes: same as web, no Drime | Yes: device, folder, Drime, WebDAV, relay. No Drive | Yes: same as iPhone |
