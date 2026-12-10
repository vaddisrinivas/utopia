# Everywhere: your apps, data, connectors and keys on every device

Goal: whatever devices are *yours* hold the same apps, data, connected accounts and keys, without an account, a server of ours, or setup.

## Who "you" are: the vault code

- First start makes a random 96-bit code (`newCode`). It never leaves your devices unencrypted. It is the sync code: `space(code)` gives the id a relay sees and the AES key it never sees.
- A device becomes yours by learning the code once: scan the QR another device shows (Settings › Storage › Add a device), or type it. Or (opt-in, web) a passkey: its WebAuthn PRF output (salt `utopia-sync-key-v1`, hashed) seals the code, kept per passkey id in `utopia-keys.json` in your Google account's app folder; Apple/Google sync the passkey, so a new device signed in to Google unlocks the code without typing it. The key never goes to Google; no PRF falls back to the code. Phase 2: NFC/Bluetooth nearby, passkeys in the native apps (associated domains).
- Losing every device loses the code: Settings shows it to write down.

## What travels

The library snapshot as before (apps, data, grants, folders, locks, push tokens), plus `vault`: your secrets and connector settings, each sealed separately with the code's key (so a folder, Drive or backup holding the snapshot sees only ciphertext):

- secrets: AI key, connected accounts (`conn`), WebDAV, Drime, webhook key, shared-app codes, your Google OAuth client (`google`)
- settings: AI server and model, which apps may use each account
- never: the code itself, locked apps' keys (`lock.*`, sealed to one device on purpose)

Each entry is `{ at, blob }`; the newer `at` wins per entry, so changing your AI key on one device and connecting Notion on another both survive. A removed secret travels as an empty blob.

## How it travels

`syncOnce` reads and writes through a transport: the existing HTTP relay (`http(s)://…`), or `nostr` (the default): a NIP-78 replaceable event per space on several public Nostr relays, signed by a key derived from the code, content `{ rev, blob }`, split into parts when large. A write re-reads after publishing: if another device's write won, it counts as a collision and merges again. Or `google`: your Google account, `{ rev, h, blob }` as one file (`utopia-sync.json`) in Drive's `appDataFolder` (scope `drive.appdata`, `storeIo` in drive.ts). Drive has no compare-and-swap, so like Nostr a write checks the revision first and reads itself back; one overtaken later at the same revision reads as a fork (merged with no base). Two first devices may create two files: the oldest wins, on every device. Folder, Google Drive and Drime stay as they are.

Phase 2: Trystero (WebRTC, found through public Nostr/BitTorrent signalling) sends changes straight between devices that are open at the same time; Bluetooth/NFC/local network nearby; a tailnet is just another route. Every route carries the same sealed snapshot, and merges are idempotent, so more routes only means sooner.

## Google: your own OAuth client

Settings › Connections takes Google's downloaded client JSON (pasted or picked): `{ "web": { client_id, … } }` or `{ "installed": { client_id, client_secret } }`. It is kept as the `google` secret, travels in the vault, and is used ahead of `app.json`'s `googleClientId`. One token serves Drive, your Google account's sync and any later Google feature (drive.ts `googleAccess`): each request asks for the scopes held plus the new ones (`include_granted_scopes`), so Google keeps adding to one grant. Web signs in with Google's script; phones with `expo-auth-session` (PKCE, the app id as redirect scheme `dev.utopia.app:/oauth`, a refresh token kept on the device only). Restricted scopes (a paid yearly assessment) only with your own client.

## Why not …

- Find My / Google's tracker network: closed to apps.
- Data inside the QR: 1–2 KB per code; the QR carries the code, the data follows over the network.
- A server of ours: public Nostr relays need none, and only see ciphertext under a random id.
