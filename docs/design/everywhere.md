# Everywhere: your apps, data, connectors and keys on every device

Goal: whatever devices are *yours* hold the same apps, data, connected accounts and keys, without an account, a server of ours, or setup.

## Who "you" are: the vault code

- First start makes a random 96-bit code (`newCode`). It never leaves your devices unencrypted. It is the sync code: `space(code)` gives the id a relay sees and the AES key it never sees.
- A device becomes yours by learning the code once: scan the QR another device shows (Settings › Storage › Add a device), or type it. Or (opt-in, web) a passkey: its WebAuthn PRF output (salt `utopia-sync-key-v1`, hashed) seals the code, kept per passkey id in `utopia-keys.json` in your Google account's app folder; Apple/Google sync the passkey, so a new device signed in to Google unlocks the code without typing it. The key never goes to Google; no PRF falls back to the code. Or nearby: **Pair nearby** (below). Phase 2 still: NFC, passkeys in the native apps (associated domains).
- Losing every device loses the code unless you kept it: Settings shows it to write down (All your devices, Your Google account). The way back with no device left is whatever survives plus the code or the passkey: Google's `utopia-sync.json`, the relay, the folder's `utopia.json` (which carries `vault` too), or a backup (its `vault`, sealed the same way). Without the code, a backup or folder still gives apps and data; secrets stay sealed and the restore counts them. No escrow beyond the passkey: the code is the recovery code. Tested end to end in `test/recovery.test.ts`.

## What travels

One CRDT store (`packages/runtime/session/crdt.ts`, TinyBase `MergeableStore`), built from the library: apps, data, grants, folders, locks, push tokens, plus `vault`: your secrets and connector settings, each sealed separately with the code's key (so a folder, Drive or backup holding the content sees only ciphertext):

- secrets: AI key, connected accounts (`conn`), WebDAV, Drime, webhook key, shared-app codes, your Google OAuth client (`google`)
- settings: AI server and model, which apps may use each account
- never: the code itself, locked apps' keys (`lock.*`, sealed to one device on purpose)

## How it merges: per cell

The old design merged whole snapshots against a base (`merge3`). It is gone. There is one engine.

- **Rows and cells.** Objects become rows, plain fields become cells. A list of `{id}` items becomes one row per item plus an order cell. Two devices that edit different fields of the same note both keep their edit.
- **Atomic cells.** `apps`, `locks` and `push` are one cell each. So is a locked app's sealed data, and each vault entry. These are replaced whole, never mixed.
- **Edit-time stamps.** Each cell is stamped with when the person edited it, not when it synced. `device.write` keeps `utopia:wat` (app id to last write time), and `edit(store, base, mine, when)` writes only what changed since the last round. So the later edit wins, whichever device syncs last. Cells outside app data (grants, folders, settings) are stamped with the sync time. Vault entries use their own `at`. Stamps come from each device's clock.
- **Deletes** are stamped too, so a delete beats an older edit and loses to a newer one. Stored content only grows: no compaction yet.
- **Older content.** An old snapshot, a backup, or a device with no base is filled in (`fill`): stamped oldest, it adds what is missing and never overwrites or deletes. A backup merge or link data uses `union`.
- **Locked apps.** The data is one sealed cell. The later save wins whole; the old merge opened it and merged inside.
- **Conflict notes stay.** `lost()` finds this device's edits since the last sync that a merge overwrote. `library.lose()` keeps them 90 days (20 at most) in `utopia:conflicts` and posts an inbox note ("Sync kept the newer X entry"). A locked app's note says where, never what. They are local to the device that lost.
- **Where it lives.** `utopia:crdt` (the store) and `utopia:syncBase` (the library after the last round), written by `crdtStore`, `crdtCommit` and `crdtRound` in `device.ts`. TinyBase persisters were not used: they are async and would need a second database beside the synchronous key store.

### Wire format `ut3`

The blob is `TAG + nonce + ciphertext`, AES-GCM, with `"spaceId:rev"` as additional data. The tag `ut3\0` marks CRDT content. `ut2\0` was a snapshot. A blob with no tag is older still.

- A device on an older Utopia cannot open `ut3` and fails. It never merges it wrong. Its own error text cannot be changed.
- A format newer than this build throws `crdt.Newer`: "Another of your devices uses a newer Utopia. Update this device to sync with it." The sync error shows it. Update every device.

### Migration from old snapshots

- The first round seeds the store from the old `utopia:syncBase` (read only). Old keys are never changed. Delete `utopia:crdt` to seed again.
- A new device reads an old `{snapshot}` blob once, and fills it in (never overwriting).
- Folder sync adds `utopia.crdt.json` next to the readable per-app files. The index vouches for its hash. If an older Utopia edits the files later, the index lacks the new hash and those edits are taken as edits.
- Shared apps carry `{crdt, members, roster}` in the signed envelope. Inbox asks are cells.

## How it travels

`syncCrdt` (relay, Nostr, Google, nearby) and `syncFolder` (folder, Drive, Drime, WebDAV) read and write through a transport: the existing HTTP relay (`http(s)://…`), or `nostr` (the default): a NIP-78 replaceable event per space on several public Nostr relays, signed by a key derived from the code, content `{ rev, blob }`, split into parts when large. A write re-reads after publishing: if another device's write won, it counts as a collision and merges again. Or `google`: your Google account, `{ rev, h, blob }` as one file (`utopia-sync.json`) in Drive's `appDataFolder` (scope `drive.appdata`, `storeIo` in drive.ts). Drive has no compare-and-swap, so like Nostr a write checks the revision first and reads itself back; one overtaken later at the same revision reads as a fork (merged with no base). Two first devices may create two files: the oldest wins, on every device. Folder, Google Drive and Drime keep their readable files as well as `utopia.crdt.json`.

Media files (`f-<app>-<hash>.<ext>`, folder.ts) never ride the relay. While sync is on, `blobs.ts` seals each with a key from the space key (`blobKey`), AES-GCM with the file name as additional data, and puts it in the storage you picked (`blobHome` in device.ts: your Google account's app folder when that is the relay, then OneDrive, Dropbox, then the folder, Drime, Drive or WebDAV) as `u-<HMAC(key, name)>.bin`: the same name on every device, so one copy serves all, and meaningless to the store. Uploads go before the data naming them; a device fetches a file on first use and checks its bytes against its name; files no data names are swept. Cap 25 MB. No store: the fetch says where to set one.

Phase 2: Trystero (WebRTC, found through public Nostr/BitTorrent signalling) sends changes straight between devices that are open at the same time; a tailnet is just another route. Every route carries the same sealed CRDT content, and merges are idempotent, so more routes only means sooner. `packages/sync/peers.ts` is that route: a `Mesh` port (Trystero adapter `trysteroMesh`, loaded only where live sync is on) with two lanes per peer carrying nearby.ts `lanIo`/`serve`, so the code proof and sealed blobs are the relay's. A synced passkey gives the same sync code on each device (`prfCode`), and an NFC tag carries the code's https link (`toNdef`/`fromNdef`). Not wired yet: `npm i trystero` and a Settings switch.

## Nearby (phase 2, phones and the Mac app)

Your devices find each other on the local network or by Bluetooth LE and sync directly (`packages/sync/nearby.ts`, the radios in `modules/utopia-nearby`, `nearbyHere.ts` between them). Apple's Multipeer and Google's Nearby Connections don't talk to each other, so it is Bonjour/mDNS plus Bluetooth LE on both.

- **Tag:** `nonce(4) ‖ HMAC-SHA256(sha256(key ‖ 3), window ‖ nonce)[:12]`, 16 bytes, window = 10 minutes; the windows either side match too. A new nonce, Bonjour name and tag every window, so a stranger sees unrelated random bytes, even between two of your devices.
- **Local network:** Bonjour `_utopia._tcp`, the tag in TXT `t`, a TCP socket of JSON lines. Of two devices whose tags match, the larger tag connects. Both send their device id sealed with the key first (proving the code), then the connecting side runs `syncCrdt` through `lanIo` (an `Io` like `nostrIo`): `get` is the other device's content sealed for a random per-connection revision, `put` merges against what was served, so changes made there meanwhile survive and a put can't be replayed into another connection. Each device keeps a base per peer (`utopia:nearBase:<peer>`); the relay's base stays as it was, so the next relay round still sees these changes as this device's.
- **Bluetooth LE:** the Utopia service UUID plus the tag as a second 128-bit UUID (iOS can't advertise service data; Android puts it in the scan response). A match only starts a relay sync: no data over Bluetooth.
- **Pairing:** the new device announces TXT `p=<name>` and listens. Yours connects: X25519, the side with the code commits to its key (`sha256(pk)`) before seeing the other's, then reveals; both show `sas = uint32(sha256(shared ‖ pkA ‖ pkB)[:4]) mod 10⁶`. Each person must say yes; then `{relay, code}` goes sealed under `sha256(shared ‖ "utopia-pair-v1")`. No silent pairing: each side asks, and nothing secret travels before both yeses.
- **Not yet:** NFC (an Android tap, or a tag that starts Pair nearby; the code is never written to a tag), sync over Bluetooth itself, background discovery on iPhone (iOS allows only overflow-area advertising there), pairing over Bluetooth.

## Google: your own OAuth client

Settings › Connections takes Google's downloaded client JSON (pasted or picked): `{ "web": { client_id, … } }` or `{ "installed": { client_id, client_secret } }`. It is kept as the `google` secret, travels in the vault, and is used ahead of `app.json`'s `googleClientId`. One token serves Drive, your Google account's sync and any later Google feature (drive.ts `googleAccess`): each request asks for the scopes held plus the new ones (`include_granted_scopes`), so Google keeps adding to one grant. Web signs in with Google's script; phones with `expo-auth-session` (PKCE, the app id as redirect scheme `dev.utopia.app:/oauth`, a refresh token kept on the device only). Restricted scopes (a paid yearly assessment) only with your own client.

## Why not …

- Find My / Google's tracker network: closed to apps.
- Data inside the QR: 1–2 KB per code; the QR carries the code, the data follows over the network.
- A server of ours: public Nostr relays need none, and only see ciphertext under a random id.
