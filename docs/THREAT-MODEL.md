# Threat model

Utopia runs app files that strangers can share. This page says what we protect, from whom, and what answers each threat. It describes the code as it is today. To report a problem, see [SECURITY.md](../SECURITY.md).

## What is protected

- **Your data:** every app's data, kept on the device.
- **Your secrets:** your AI key and your sync code.
- **Your device:** camera, location, contacts, files and the other native features.
- **Your choices:** which apps you installed, what you allowed, and which publisher an app came from.

## Who from, and what answers it

| Threat | Mechanism | Where |
|---|---|---|
| **A hostile app file.** It tries to run code, or to reach a feature or site it did not declare. | Apps are data only: a fixed set of components, actions and pure functions. Nothing is evaluated as code. A static check rejects bad files. Every native call passes a gate: the permission must be declared, and `fetch` must be `https` to a declared host. You see the same list on a consent screen and must tap Allow before an app with permissions runs. | `check()`, `gate()` in `src/utopia/package.ts`; consent in `src/app/app/[id].tsx` |
| **A hostile app, loading content.** It embeds a page, video or animation. | Embed, Lottie and Video load only `https` URLs on the app's declared hosts. Other media waits for your tap. | `src/renderer/kit.tsx` |
| **A hostile link, file or QR.** It installs or replaces an app. | Every route (link, file, QR, source, Discover) is parsed and checked before install. A changed signed app is refused. An update that asks for more permissions, hosts or data does not arrive on its own. | `fromLink()`, `receive()`, `library.install()` in `src/utopia/device.ts`; `admit()` in `src/utopia/sign.ts` |
| **A hostile app source or catalog.** | A source is only a list. Each app it offers goes through the same check and install gate. A source cannot grant permissions. | `library.refresh()`, `library.fetchApp()` |
| **A swapped or tampered app.** | Publishers sign with ed25519. The device pins the first publisher key it sees for an app id and refuses a different one. | `src/utopia/sign.ts` |
| **A curious or malicious sync relay.** | Sync content is encrypted on the device with AES-GCM. The key comes from the sync code (Argon2id, then labelled HKDF for the space id and the key, so the id the relay sees reveals nothing about the key; spaces made by earlier builds used PBKDF2-SHA256 and are upgraded on the next sync; the vault, app locks, shared apps and nearby sync still derive from the code with PBKDF2 until they are migrated) and never leaves the device. The blob is bound to its space id and revision, so it opens only where it was written. On the HTTP relay a space is a snapshot plus deltas (only the cells changed since), each sealed under its own revision, so the relay can't reorder, repeat, move or splice them; a missing one is noticed (a gap in the revisions) and a rolled-back head is refused. The relay does see how many deltas there are, their sizes and when they arrive. The relay (HTTP, Nostr or Google) sees a random space id, a revision number and ciphertext. Tampered data fails to decrypt. | `src/utopia/sync.ts` |
| **A lost or stolen device that holds the sync code.** | By default the code is the key, so such a device reads and writes everything until you change the code on all your devices. With **device keys** (Settings › Devices) the relay copy is sealed under a random content key K that no code derives. Each device holds K wrapped to its own X25519 key in a ring on the relay; a joining device posts a request and an enrolled one approves it after you compare a 6-digit check code. **Remove** starts a new epoch: a fresh K′ wrapped to every device but the removed one, which cannot read anything written afterwards. The ring is MAC'd under K, so someone with only the code can read who the devices are but cannot forge a ring, remove a device or enrol themselves; a removed device believes it was removed only when the ring proves its writer knew the key it held. A **recovery key** (128 random bits, shown once, never stored on a device) is one more ring member: a note sealed to it names the code and K, so a new device recovers with the key alone. The relay sees only ids and ciphertext; there is no escrow. | `src/utopia/devicekeys.ts`, `src/utopia/devicesync.ts` |
| **Whoever holds your storage: a folder's cloud, Google Drive, Drime, WebDAV, OneDrive or Dropbox.** | The library's own files there (index, each app and its data, the merge content, media, backups) are AES-GCM ciphertext by default, under a key from the sync code (Argon2id, then labelled HKDF `utopia/storage/v1`), with the file name as associated data so a file opens only as itself. File names (app ids) and sizes are visible. Plain files already there are moved to sealed ones on the first round, each read back before the next. **Keep files readable** (Settings → Storage) is a deliberate opt-out. A service's trash may keep older plain copies for its retention period. Backups use their own v2 key (`utopia/backup/v2`; an older v1-sealed file still opens), and each backup to storage is read back and opened before older ones are trimmed. | `src/utopia/sealed.ts`, `src/utopia/backup.ts`, `src/utopia/backups.ts` |
| **Someone you share one app with.** | A shared app has its own code and space, never your sync code or content key. Every write is signed by the writer's key and accepted only from an owner or editor on the roster the owner signed, so a viewer or anyone with only the link can read but not write. Removing someone moves the share to a new code sealed to each person who stays and closes the old space. Leaving, removing and re-keying never delete anyone's copy: a leaver's last changes are sent first and their copy stays; what a removed person added before stays with the rest; a member follows a move and sends what it had not sent. | `src/utopia/shared.ts`, `test/sharedNoLoss.test.ts` |
| **A diagnostics report that leaks.** | The Sync screen's record and "Copy diagnostics" hold states, counts and a plain sentence for the last error: never the sync code, a relay or share address, an app name or any data (an error's text is scrubbed of addresses and long ids). The relay's `/metrics` and logs name routes by group, never a space id. | `src/utopia/syncStatus.ts`, `scripts/relay.mts` |
| **A tampered or odd sync write.** | Sync merges per cell (TinyBase CRDT), not per snapshot. A cell carries the time the person edited it, not the time of the sync. The newer edit wins and an older one cannot overwrite it; a cell stamped far ahead of the receiver's clock is held back, so a device with a wrong clock cannot win every conflict. Locked apps' data is one sealed cell: the later save wins whole, and the version that lost is kept sealed beside it (never shown or sent to an AI until the app is unlocked on a device that holds its key). | `src/utopia/crdt.ts`, `crdtStore()` in `src/utopia/device.ts` |
| **A device on an older Utopia.** | New content is tagged `ut3`. An older Utopia cannot open it and fails rather than merge it wrong. Content that carries compaction floors is `v` 2, which a build that knows only `v` 1 refuses the same way. A newer format than this build knows throws "Another of your devices uses a newer Utopia. Update this device to sync with it." The v2 key (tag `ut4`) is such a format for older builds: when a device upgrades a space it leaves a `ut4` marker at the old address, so a device still on the old build says so instead of syncing into a space nobody reads. A new device reads an old snapshot once, fills gaps from it, and never lets it overwrite or delete. | `open()` in `src/utopia/sync.ts`; `Newer` in `src/utopia/crdt.ts` |
| **A hostile service in sign-in.** | OAuth sign-in runs through `expo-auth-session`: PKCE (S256), a state check, no client secret, a 5-minute limit. Tokens go into the `conn` secret, never into a snapshot, backup or URL. | `src/utopia/oauth.ts` |
| **A hostile MCP server, or a stranger reaching ours.** | The client is the official MCP SDK, but every message still goes through the connector's `send`: size and time caps, the `fwdRefusal` SSRF check on the relay, and the per-app permission gate. Our server answers 401 without the owner's bearer token. It also needs `Accept: application/json, text/event-stream` (otherwise 406) and offers only apps you opted in. | `src/utopia/connector.ts`, `packages/runner/mcp.ts`, `packages/runner/mcpHttp.ts` |
| **A page, frame or app reaching the Mac's hardware.** | The Mac shell answers only the app's own pages in the top frame: another site or an iframe gets "Only Utopia's own pages can use the Mac app". All features sit in one op registry (one file per op), and an unregistered op fails. Ops marked `native` answer the phones' `{"native": …}` calls, after the usual app gate. The rest are reachable only through `utopiaMac.call` by Utopia's own code. macOS asks for camera, microphone, location, calendar and contacts itself. | `desktop/mac/bridge.swift`, `desktop/mac/ops/` |
| **A tool library with a copyleft licence.** | `openpgp` (LGPL) is not in the JS bundle. It is a separate file, `public/tools/openpgp.min.mjs`, loaded on first use. A licence check fails the build if another LGPL package reaches the bundle or if a package is not permissive. | `scripts/tools-licences.mts`, `docs/tools/THIRD-PARTY.md` |
| **Someone holding the unlocked phone.** | "One app only" mode shows a single app. With an exit code, Settings needs the code, or Face ID, fingerprint or the phone passcode. On Android the screen is also pinned. | `src/utopia/lock.ts` |
| **Another app on the same device.** | Each app has its own data. It reads another app's data only if that app lists the key in `shares` and you allowed the reader. Reads are read-only. | `linked()` in `src/utopia/home.ts` |
| **Apps acting on each other.** | Workflows move items between apps only when you switch on both apps, and a loop stops after a few hops. | `packages/runner/flows.ts` |
| **A crafted file that hangs or crashes.** | Component count is capped, paths and values are checked, and computed errors are contained. Tests press every button of every catalog app. An action stops after 5,000 steps or 4 seconds of running without a wait (migrations get more). | `check()`, `src/utopia/runtime.ts`, `test/guards.test.ts`, `test/apps.test.tsx` |
| **A tool that hangs or eats memory.** | Every tool run has a clock (2 minutes) and byte caps on files read (256 MB), files written (256 MB) and text returned (8 M characters). Past any of them the run is stopped with a message, and a stopped tool can no longer read or write. On the web the tool's signed script runs in a Worker that is terminated; on phones the hidden WebView is dropped and restarted. | `src/utopia/toolhost.ts`, `packages/tools/host*.ts*`, `test/toolhost.test.ts` |

## What the Mac bridge exposes

Each op is one file in `desktop/mac/ops/`. Ops marked "own" are not routed from apps' native calls.

| Op | Exposes | Prompt |
|---|---|---|
| `location`, `address` | Your position; an address from it | macOS location |
| `events`, `addEvent` | Read calendar events; add one | macOS calendar |
| `pickContact` | One contact you choose in a popover, not the address book | macOS contacts |
| `clipboard`, `paste` | Read or write the clipboard; paste | none |
| `ble` | Bluetooth scan and connect, for apps with the bluetooth permission | macOS Bluetooth |
| `spotlight` (own) | Registers app items with Spotlight search | none |
| `secretGet`, `secretSet`, `secretDel` (own) | The login Keychain, under this app's service | none |
| `unlock` | Touch ID or the Mac password, for the app lock | system sheet |
| `speak`, `haptic`, `badge`, `settings`, `device`, `awake`, `battery`, `share` | Speech, trackpad tap, Dock badge, opening System Settings, device info, keep-awake, battery level, share menu | none |
| `loginItem` (own) | Start Utopia at login (macOS 13+) | none |

Existing ops (notifications, print, OCR, nearby, file panels, downloads, `utopia://` links) are unchanged.

## Known limits

These are high level on purpose.

- Unsigned apps are not pinned to a publisher. Signing is optional, and the consent screen says when an app is unsigned.
- Consent is per app. An update that stays within what you allowed does not ask again.
- Secrets (AI key, sync code, connected accounts) are kept per platform. iPhone and Android: the Keychain or Keystore, this device only, unlocked only. Web: AES-GCM under a non-extractable key held in IndexedDB. A copied localStorage or disk image holds no plain value, but code running in the page can still ask the browser to decrypt. Where IndexedDB or WebCrypto is missing (some private modes, plain-http pages), the web build stores nothing: a secret lasts until the tab closes and Utopia says so. A plain copy an older version left in localStorage is still read, and is sealed the first start that can. The Mac app's Keychain ops exist, but nothing calls them yet: the Mac app uses the web build's storage.
- A memory limit can't be set on a tool or a Worker from inside a browser. Tools are bounded by their time and by the bytes they are given and may return; a tool that allocates a lot inside those bounds can still slow the page until the clock stops it.
- Without device keys, anyone who has the sync code can read and change your synced data. Treat it like a password. A typed code is checked for strength and a weak one gets a warning (never a refusal); generated codes are 96 bits.
- Removing a device protects what is written after it. The removed device keeps what it already read, the old relay copy stays readable with the old key (it is overwritten once, when device keys are turned on), and every secret it could see (AI keys, storage logins) stays known to it: change them.
- With device keys, any enrolled device can approve or remove any other. A stolen, unlocked, enrolled device can remove your others before you remove it; remove it first, and keep the recovery key.
- With device keys, media files, the sealed files in your storage, backups, app locks and the vault still use the code-derived key; moving them onto the content key (with a re-encrypt) is not done yet. Nearby sync follows the content key.
- A device offline across more than eight removals cannot tell it was removed (it stays idle on the old space); remove it from the list and join again.
- Someone with only the code can fill the join-request list with noise or overwrite the ring blob: this can delay enrolment, never grant access; enrolled devices put the genuine ring back on their next round.
- The sync relay can delay or withhold data, and can show you an older copy. A relay that answers a write with yes and keeps nothing is caught by a read-back after the write, and an older copy by the highest revision seen; a relay that lies consistently to one device is not detectable from that device alone (another device's round shows it). Removed apps stay on the device in Recently removed for 30 days (sealed if locked). It also sees that cells changed, and how large the blob is, but not their content.
- Sync keeps a timestamp per cell and per deletion. Deleted-cell markers older than 180 days are dropped (compaction), so sync data stops growing with every delete. A device that was away longer than that removes, on its next sync, what it still held that others deleted, so nothing comes back; what it added or edited meanwhile is kept. The one exception: an edit of an item that others deleted, made on a device away longer than 180 days, goes with the item, and is listed in the conflict history.
- Edit times come from each device's own clock. A cell stamped more than 5 minutes ahead of the receiving device's clock is held back (not lost: the sender keeps it) until that clock reaches it, and the inbox says once a day that a device's clock is off. A clock that is behind, or ahead by less than that, can still win or lose a conflict it should not.
- When two devices change the same cell (or one deletes what the other edited) the newer stamp holds the cell and the other version is kept, with both device names and times, as an open conflict in the synced store (table `k`). It is encrypted like all sync content, is never dropped by age, size or compaction, and stays until a person (or an AI they approve) settles it. Settling is a synced edit and can be undone; a settled record is kept a year, 200 at most. A locked app's two versions stay sealed; the AI path (only on tap) sends just the two versions of that one record to the AI the person set up and is never offered for a locked app. A device name rides in the store (table `d`) so each version says where it came from; the relay still sees only ciphertext and size.
- A device on an older Utopia cannot sync with newer ones until updated. The old build's own error text cannot be changed.
- Sign-in sheets and MCP calls on the web go through the page's browser, or through your relay's `/fwd` if you turned it on. The relay then sees the call in the clear. `/fwd` does not check what a public name resolves to.
- Mac bridge handlers for Bluetooth, contacts, calendar, location, Spotlight and Touch ID compile, but have not been run on a real Mac: unverified at runtime. Calendar events ignore repeat rules.
- The Mac `unlock` op asks for Touch ID or the Mac password (LocalAuthentication). What it protects is the app lock, not the Mac.
- The openpgp asset is loaded from the app's own files. On phones, whether the tool host can fetch it is unverified.
- Shared apps: ownership can't be handed to another person yet; a removed person keeps the copy they had and, like any reader, knows what they read. The owner's signing key is pinned in the link, so losing every owner device ends the share (members keep their copies).
- Public Nostr relays forget data nobody touches. Utopia puts the newest copy back on every relay when it reads it (once a day), but it can't make them keep it: keep a backup or add a second place.
- Your own devices are trusted: data that arrives through sync is taken as yours.
- The exit code protects Settings, not the phone. Anyone who can turn the phone off, or restart it, is outside what it can promise.

Fixes for these are tracked in the project roadmap.

## Out of scope

- A rooted, jailbroken or already compromised device or browser.
- Malware, keyloggers or screen capture on your phone.
- A malicious operating system, or a malicious Utopia build you chose to install.
- What a declared host does with data you send it. Utopia limits where an app may connect, not what the site does.
- What your AI provider does with prompts you send with your own key.
- Someone who has both your unlocked phone and your exit code.
- Denial of service against a relay you chose to run or use.
