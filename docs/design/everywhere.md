# Everywhere: your apps, data, connectors and keys on every device

Goal: whatever devices are *yours* hold the same apps, data, connected accounts and keys, without an account, a server of ours, or setup.

## Who "you" are: the vault code

- First start makes a random 96-bit code (`newCode`). It never leaves your devices unencrypted. It is the sync code: `space(code)` gives the id a relay sees and the AES key it never sees.
- A device becomes yours by learning the code once: scan the QR another device shows (Settings › Storage › Add a device), or type it. Or (opt-in, web) a passkey: its WebAuthn PRF output (salt `utopia-sync-key-v1`, hashed) seals the code, kept per passkey id in `utopia-keys.json` in your Google account's app folder; Apple/Google sync the passkey, so a new device signed in to Google unlocks the code without typing it. The key never goes to Google; no PRF falls back to the code. Or nearby: **Pair nearby** (below). Phase 2 still: NFC, passkeys in the native apps (associated domains).
- Losing every device loses the code unless you kept it: Settings shows it to write down (All your devices, Your Google account). The way back with no device left is whatever survives plus the code or the passkey: Google's `utopia-sync.json`, the relay, the folder's `utopia.json` (which carries `vault` too), or a backup (its `vault`, sealed the same way). Without the code, a backup or folder still gives apps and data; secrets stay sealed and the restore counts them. No escrow beyond the passkey: the code is the recovery code. Tested end to end in `test/recovery.test.ts`.

## What travels

The library snapshot as before (apps, data, grants, folders, locks, push tokens), plus `vault`: your secrets and connector settings, each sealed separately with the code's key (so a folder, Drive or backup holding the snapshot sees only ciphertext):

- secrets: AI key, connected accounts (`conn`), WebDAV, Drime, webhook key, shared-app codes, your Google OAuth client (`google`)
- settings: AI server and model, which apps may use each account
- never: the code itself, locked apps' keys (`lock.*`, sealed to one device on purpose)

Each entry is `{ at, blob }`; the newer `at` wins per entry, so changing your AI key on one device and connecting Notion on another both survive. A removed secret travels as an empty blob.

## How it travels

`syncOnce` reads and writes through a transport: the existing HTTP relay (`http(s)://…`), or `nostr` (the default): a NIP-78 replaceable event per space on several public Nostr relays, signed by a key derived from the code, content `{ rev, blob }`, split into parts when large. A write re-reads after publishing: if another device's write won, it counts as a collision and merges again. Or `google`: your Google account, `{ rev, h, blob }` as one file (`utopia-sync.json`) in Drive's `appDataFolder` (scope `drive.appdata`, `storeIo` in drive.ts). Drive has no compare-and-swap, so like Nostr a write checks the revision first and reads itself back; one overtaken later at the same revision reads as a fork (merged with no base). Two first devices may create two files: the oldest wins, on every device. Folder, Google Drive and Drime stay as they are.

Media files (`f-<app>-<hash>.<ext>`, folder.ts) never ride the relay. While sync is on, `blobs.ts` seals each with a key from the space key (`blobKey`), AES-GCM with the file name as additional data, and puts it in the storage you picked (`blobHome` in device.ts: your Google account's app folder when that is the relay, then OneDrive, Dropbox, then the folder, Drime, Drive or WebDAV) as `u-<HMAC(key, name)>.bin`: the same name on every device, so one copy serves all, and meaningless to the store. Uploads go before the data naming them; a device fetches a file on first use and checks its bytes against its name; files no data names are swept. Cap 25 MB. No store: the fetch says where to set one.

Phase 2: Trystero (WebRTC, found through public Nostr/BitTorrent signalling) sends changes straight between devices that are open at the same time; a tailnet is just another route. Every route carries the same sealed snapshot, and merges are idempotent, so more routes only means sooner.

## Nearby (phase 2, phones and the Mac app)

Your devices find each other on the local network or by Bluetooth LE and sync directly (`src/utopia/nearby.ts`, the radios in `modules/utopia-nearby`, `nearbyHere.ts` between them). Apple's Multipeer and Google's Nearby Connections don't talk to each other, so it is Bonjour/mDNS plus Bluetooth LE on both.

- **Tag:** `nonce(4) ‖ HMAC-SHA256(sha256(key ‖ 3), window ‖ nonce)[:12]`, 16 bytes, window = 10 minutes; the windows either side match too. A new nonce, Bonjour name and tag every window, so a stranger sees unrelated random bytes, even between two of your devices.
- **Local network:** Bonjour `_utopia._tcp`, the tag in TXT `t`, a TCP socket of JSON lines. Of two devices whose tags match, the larger tag connects. Both send their device id sealed with the key first (proving the code), then the connecting side runs `syncOnce` through `lanIo` (an `Io` like `nostrIo`): `get` is the other device's library sealed for a random per-connection revision, `put` merges against what was served, so changes made there meanwhile survive and a put can't be replayed into another connection. Each device keeps a base per peer (`utopia:nearBase:<peer>`); the relay's base stays as it was, so the next relay round still sees these changes as this device's.
- **Bluetooth LE:** the Utopia service UUID plus the tag as a second 128-bit UUID (iOS can't advertise service data; Android puts it in the scan response). A match only starts a relay sync: no data over Bluetooth.
- **Pairing:** the new device announces TXT `p=<name>` and listens. Yours connects: X25519, the side with the code commits to its key (`sha256(pk)`) before seeing the other's, then reveals; both show `sas = uint32(sha256(shared ‖ pkA ‖ pkB)[:4]) mod 10⁶`. Each person must say yes; then `{relay, code}` goes sealed under `sha256(shared ‖ "utopia-pair-v1")`. No silent pairing: each side asks, and nothing secret travels before both yeses.
- **Not yet:** NFC (an Android tap, or a tag that starts Pair nearby; the code is never written to a tag), sync over Bluetooth itself, background discovery on iPhone (iOS allows only overflow-area advertising there), pairing over Bluetooth.

## Google: your own OAuth client

Settings › Connections takes Google's downloaded client JSON (pasted or picked): `{ "web": { client_id, … } }` or `{ "installed": { client_id, client_secret } }`. It is kept as the `google` secret, travels in the vault, and is used ahead of `app.json`'s `googleClientId`. One token serves Drive, your Google account's sync and any later Google feature (drive.ts `googleAccess`): each request asks for the scopes held plus the new ones (`include_granted_scopes`), so Google keeps adding to one grant. Web signs in with Google's script; phones with `expo-auth-session` (PKCE, the app id as redirect scheme `dev.utopia.app:/oauth`, a refresh token kept on the device only). Restricted scopes (a paid yearly assessment) only with your own client.

## Why not …

- Find My / Google's tracker network: closed to apps.
- Data inside the QR: 1–2 KB per code; the QR carries the code, the data follows over the network.
- A server of ours: public Nostr relays need none, and only see ciphertext under a random id.
