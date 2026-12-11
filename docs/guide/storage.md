---
title: Storage
summary: Keep your apps on this device, on all your devices (encrypted sync, no server to set up), in your own Google account (encrypted, sign in with Google), or in a folder, Google Drive or Drime.
---

# Storage

By default everything stays on the device you are using. In Settings → Storage you can also keep a copy in a folder, or sync several devices. You pick one place at a time. Choosing a new one steps the old one aside.

Settings → Storage shows **In use now** and when it last synced.


![Settings → Storage](img/settings-storage.png)

## This device only

Nothing is copied anywhere else. This is the default.

- Phones keep your data on the device until you delete the app.
- A web browser may delete its storage when space runs low. Under **This device only**, Settings → Storage shows **Browser storage**: whether the browser promises to keep it, and how much room it uses.

For a safety copy, use Settings → Backup: **Export everything** makes one file. Your keys and logins go in sealed with your sync code; the code itself never does.

## A folder

Choose **A folder**. Every app and its data becomes a plain file in a folder. Anything that syncs a folder can carry it to your other devices: iCloud, Dropbox, OneDrive, Google Drive for desktop, Syncthing. Pick the same folder on each device. Apps can also show your photos, videos and music from it.

Tap **Choose folder**, then **Sync** to sync now. The link button forgets the folder.

Files in a folder are plain, readable files. They are not encrypted. A locked app's data and your keys and logins are the exception: they are sealed.

- **Web**: **Choose folder** opens a real folder. This needs Chrome or Edge. Other browsers say they cannot open folders.
- **Mac app**: choosing a folder is not built yet. Use WebDAV or the relay.
- **iPhone, iPad**: pick a folder from Files (iCloud, Drive, OneDrive, Dropbox).
- **Android**: pick any folder.

## Google Drive

On the web, tap **Connect Google Drive**. Utopia makes one folder named Utopia and sees only the files it made there. Nothing else in your Drive.

- Web; phones from the build with `expo-auth-session` (see Your Google account). The Mac app: not yet.
- The button is off until there is a Google client: the build's, or yours (add it under **Your Google account**). If it is off, Settings says so.
- The sign-in lasts about an hour. After a reload, Sync may show Google's window again.

## Drime

Phones only. Under **A folder**, open **More**, paste a Drime access token (in Drime: Account settings → Developers) and tap **Connect Drime**. Utopia checks the token first and keeps its files in a folder named Utopia.

Drime refuses browsers, so this does not work on the web or in the Mac app. The token stays on the device with your other secrets.

## WebDAV

Under **A folder**, open **More** and enter a WebDAV address, such as one made by rclone or Nextcloud: `https://user:pass@host/Utopia/`. Utopia keeps the password in the secure store, not in the folder.

## Any storage (S3, your own server)

Under **A folder → More**, paste a connector's JSON and its key, then **Use this storage**. The connector needs four ops: `list`, `get`, `put` and `delete` (`url` is optional). Nothing else in Utopia changes: your apps, data and photos go there like to any folder, and Utopia keeps the key in the secure store.

An S3 bucket (AWS, Backblaze B2, MinIO, Cloudflare R2). The key is `access-key-id:secret`:

```json
{"id": "s3", "name": "My bucket", "base": "https://s3.eu-west-1.amazonaws.com/my-bucket",
 "auth": {"type": "basic"}, "sign": {"type": "sigv4", "region": "eu-west-1", "service": "s3"}, "retry": {},
 "ops": {
  "list": {"path": "/", "query": {"list-type": "2"}},
  "get": {"path": "/{name}"},
  "put": {"method": "PUT", "path": "/{name}", "body": "{data}"},
  "delete": {"method": "DELETE", "path": "/{name}"}}}
```

Your own server (a bearer token), or WebDAV (`"method": "PROPFIND"` with a `Depth: 1` header) are the same shape. The ops are described in the [connector reference](../reference/connectors.md#storage-ops-and-more-op-fields). The list may be a JSON list of names (or of objects, with `map` to a `name`), or the XML S3 and WebDAV send.

- **Where it won't work:** a service that refuses browsers (no CORS) can't be used on the web or in the Mac app unless you send it through a relay; files can't go through a relay at all, so use a phone for those.
- The storage is the folder: one place at a time, and choosing it steps the others aside.

## All your devices

Tap **All your devices**, then **Sync now**. Your apps, data, connected accounts, AI key and settings follow you to every device that has your sync code.

- Your code is made on the first start. To add a device, tap **Pair** on one and **Scan to pair** on the other, or type the same code.
- The relay is `nostr` by default: free public Nostr relays, nothing to set up. Or give your own under **More** (`scripts/relay.mts`). **More** also has the field to join someone's shared app by its link.
- Edits made on two devices are merged. Both survive. A device joining keeps what only it had.
- Write your code down: with it, a new device gets everything back if you lose every device (see [Lost all your devices](#lost-all-your-devices)).

### Your devices nearby

On phones and the Mac app, **Find my devices nearby** (on by default on phones) lets your devices with the same code sync straight to each other when they're near, with no relay and no internet.

- **Same Wi-Fi:** they find each other and sync directly, sealed with your code's key exactly as through the relay. The first time, iPhone and Mac ask to find devices on your local network.
- **Bluetooth only:** a device nearby makes yours sync through the relay right away. Android looks while Utopia is open; iPhone while it's on screen.
- **A new device:** tap **Pair nearby** on it (same Wi-Fi). Your other device asks **Pair *name*?**. Both show a 6-digit number: say yes on both only if the numbers match. Then the code goes across, encrypted. Nothing pairs without both yeses.
- What others nearby see: a random tag that changes every 10 minutes and looks different each time. Only your devices can tell it's yours. A device waiting to pair shows its name until it's paired or 2 minutes pass.
- The web can't look for devices nearby: it keeps syncing through the relay.

### The order sync tries (fallbacks)

**All your devices → More → Sync order** is a list, tried in turn, and the first that works ends the round: `nearby, peers, relay, nostr, folder`.

- **nearby:** your devices on the same Wi-Fi, found now.
- **peers:** a device's last known address (its LAN or Tailscale address, remembered after you pair or sync nearby), tried directly. Add addresses by hand under **Device addresses**: `host:port`, a Tailscale name works. Phones and the Mac app dial it with the same encrypted channel as a device found nearby (only addresses of your own paired devices, and the other side must still prove it holds your sync code). The web can't open raw connections: there this step says "not available here" and the next one runs.
- **relay:** your relay, or your Google account.
- **nostr:** the free public Nostr relays. Everything is sealed with your code's key first. It is on if Nostr is your relay; to use it as a fallback for your own relay, name it in the list (the first save makes the list explicit).
- **folder:** your folder or other storage.

A step that isn't set up is skipped; one that fails is logged and the next tries. Every step runs the same encrypted merge. Leave the field empty for the default order. **In use now** says which step carried the last sync. The web has no nearby or peers steps.

### Photos and files

The relay carries your data, not your photos, recordings and other files. While **All your devices** or **Your Google account** is on, each file an app keeps goes, sealed with your sync code, to the storage you picked:

1. **Your Google account**, when that is how you sync: its hidden app folder.
2. Otherwise **OneDrive** or **Dropbox**, if connected in Settings → Backup.
3. Otherwise your folder: **A folder**, Google Drive, Drime or WebDAV.

- Another device fetches a file the first time an app opens it, then keeps it.
- The same file added on two devices is stored once. A file nothing names any more is removed.
- Up to 25 MB a file. Bigger ones stay on the device that added them.
- With none of these set, a file added on one device doesn't open on another, and the app says where to set one.
- In the storage, a file is `u-<random>.bin`: ciphertext, with nothing about which app or what's in it.

What the relays see: a random ID, a revision number, and ciphertext. Your sync code makes the key on your device. No relay ever has it. Secrets also travel sealed one by one, so a folder or backup that holds your data still sees only ciphertext for them.

Your relay can also forward some connector calls. That path is not encrypted: see [Connectors](connectors.md).

## Your Google account

Tap **Your Google account**, then **Sign in with Google**. Do the same on each device. Everything that **All your devices** carries goes into one file in a hidden folder of your own Google Drive (Drive's app folder: you don't see it in Drive, and Utopia sees nothing else).

- **Your Google client**: a build without one asks for yours first. Google wants one client per kind, both from Google Cloud › APIs & Services › Credentials › Create credentials › OAuth client ID:
  - **Web** (for the web and the Mac app): type *Web application*, with the address you open Utopia at (`https://apps.thetechcruise.com`, or your own) under *Authorised JavaScript origins*. Download its JSON and paste or pick it in Utopia on the web.
  - **Phones** (iPhone, iPad and Android): type *iOS*, with the app's id as the bundle id (`dev.utopia.app` in this build). Paste its client id in Utopia on a phone. Android uses the same one.
  - With one set, it sits under **More**, to change or remove. Both reach your other devices with your secrets.
  - While your Google project is in *Testing*, add your own Google address as a test user, and Google signs you out every 7 days. Publish it (*In production*) to stop that: Drive's two permissions need no review.
- The file is sealed on the device with your sync code, as above. Google holds only ciphertext.
- On your first device that's all. On the next one, Utopia sees the data is already there and asks how to unlock it: **Unlock with passkey**, the code from your other device, or **Scan to pair**.
- **Add a passkey** (web, opt-in): makes a passkey that Apple or Google syncs to your other devices. Your sync code is kept in Google sealed under a key only that passkey can give (WebAuthn PRF), never the key itself. A new device then needs no code: sign in with Google, tap **Unlock with passkey**. Browsers or passkeys without PRF say so; your code still works.
- Two devices writing at once both keep their changes: a write is read back, and one that lost merges again.
- **Sign out** stops syncing here. Your data stays in Google and on this device.
- Phones sign in through the system browser and keep a refresh token in the Keychain or Keystore, on that device only. This needs a phone build that includes `expo-auth-session`.

### What Google asks you to allow

| Scope | Used for | Google's tier |
| --- | --- | --- |
| `drive.appdata` | Your Google account's sync file | Non-sensitive: no review |
| `drive.file` | The Utopia folder (Google Drive above) | Non-sensitive: no review |
| Sensitive (e.g. Calendar, Tasks) | Not asked today; a later feature would add it to the same sign-in | Sensitive: Google's free verification before a published app shows them without a warning |
| Restricted (all of Drive, Gmail) | Not asked by Utopia | Restricted: a paid yearly security assessment. Only with your own Google client (Settings › Storage › Your Google account), where you are the developer |

## Lost all your devices

A new device gets everything back from what you still have. Open Utopia on it: the welcome has **I lost my devices**. (Settings → Help → Show the intro brings it back.)

| What you still have | What comes back |
| --- | --- |
| Your Google account and your sync code | Everything: apps, data, connected accounts, MCP servers, AI key and settings |
| Your Google account and a passkey (web) | Everything, no code to type: tap **Unlock with passkey** |
| Your sync code, with **All your devices** on | Everything, from the relay. Public Nostr relays may drop data nobody has touched for a long time, so also keep a backup |
| Your folder (iCloud, Dropbox, WebDAV…) | Apps and data at once. Keys and logins come in once you type your sync code |
| A backup and your sync code | Everything. Keys and logins ride in the backup, sealed with your code |
| A backup, no code | Apps and data. Keys and logins stay sealed: sign in to each again |

Steps:

- **Google account:** **From my Google account**, then **Sign in with Google**. Utopia sees your data there and asks for the code (or the passkey).
- **Backup:** **From a backup file or folder**. If you have your code, type it first under **All your devices** (sync can stay off). Then **Import** or **Show backups there**. If keys stayed sealed, the restore says how many.
- **Code only:** **I have my sync code**. Type it and tap **Sync now**.

Your sync code is the key to everything sealed. Settings → Storage shows it under **All your devices** and **Your Google account**. Write it down. Lose the code, every device and the passkey, and nobody can open your keys and logins: not Google, not us.

Not carried: which apps you pinned and the home layout come back from a backup, not from sync (each device keeps its own). Locked apps' data needs the code that was in use when you locked it. History stays on the old device.

## What is encrypted

| Where | Encrypted? |
| --- | --- |
| This device only | Protected by the device or browser |
| Folder, Google Drive, Drime, WebDAV | No: plain files you can read |
| All your devices (relay) | Yes, end to end |
| Photos and files while syncing (any storage above) | Yes, end to end, sealed with your sync code |
| Your Google account | Yes, end to end: Google holds ciphertext |
| Secrets (AI key, logins, tokens, your Google client) | Kept in the Keychain or Keystore on phones; encrypted in the browser on web. They reach your other devices sealed with your sync code; the code itself never leaves the device |

## Where it works

| Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- |
| Yes: device, folder (Chrome/Edge), Drive, WebDAV, relay, Google account, passkey | Yes: same as web, no Drime, no passkey; devices nearby (Wi-Fi and Bluetooth) | Yes: device, folder, Drime, WebDAV, relay; Drive and Google account from the expo-auth-session build. No passkey (the code or Pair); devices nearby | Yes: same as iPhone |
