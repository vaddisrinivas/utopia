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
| **A curious or malicious sync relay.** | Sync content is encrypted on the device with AES-GCM. The key comes from the sync code (Argon2id, then labelled HKDF for the space id and the key, so the id the relay sees reveals nothing about the key; spaces made by earlier builds used PBKDF2-SHA256 and are upgraded on the next sync; the vault, app locks, backups, shared apps and nearby sync still derive from the code with PBKDF2 until they are migrated) and never leaves the device. The blob is bound to its space id and revision, so it opens only where it was written. The relay (HTTP, Nostr or Google) sees a random space id, a revision number and ciphertext. Tampered data fails to decrypt. | `src/utopia/sync.ts` |
| **A tampered or odd sync write.** | Sync merges per cell (TinyBase CRDT), not per snapshot. A cell carries the time the person edited it, not the time of the sync. The newer edit wins and an older one cannot overwrite it. Locked apps' data is one sealed cell: the later save wins whole, and the device that lost lists the conflict without showing what was lost. | `src/utopia/crdt.ts`, `crdtStore()` in `src/utopia/device.ts` |
| **A device on an older Utopia.** | New content is tagged `ut3`. An older Utopia cannot open it and fails rather than merge it wrong. A newer format than this build knows throws "Another of your devices uses a newer Utopia. Update this device to sync with it." The v2 key (tag `ut4`) is such a format for older builds: when a device upgrades a space it leaves a `ut4` marker at the old address, so a device still on the old build says so instead of syncing into a space nobody reads. A new device reads an old snapshot once, fills gaps from it, and never lets it overwrite or delete. | `open()` in `src/utopia/sync.ts`; `Newer` in `src/utopia/crdt.ts` |
| **A hostile service in sign-in.** | OAuth sign-in runs through `expo-auth-session`: PKCE (S256), a state check, no client secret, a 5-minute limit. Tokens go into the `conn` secret, never into a snapshot, backup or URL. | `src/utopia/oauth.ts` |
| **A hostile MCP server, or a stranger reaching ours.** | The client is the official MCP SDK, but every message still goes through the connector's `send`: size and time caps, the `fwdRefusal` SSRF check on the relay, and the per-app permission gate. Our server answers 401 without the owner's bearer token. It also needs `Accept: application/json, text/event-stream` (otherwise 406) and offers only apps you opted in. | `src/utopia/connector.ts`, `packages/runner/mcp.ts`, `packages/runner/mcpHttp.ts` |
| **A page, frame or app reaching the Mac's hardware.** | The Mac shell answers only the app's own pages in the top frame: another site or an iframe gets "Only Utopia's own pages can use the Mac app". All features sit in one op registry (one file per op), and an unregistered op fails. Ops marked `native` answer the phones' `{"native": …}` calls, after the usual app gate. The rest are reachable only through `utopiaMac.call` by Utopia's own code. macOS asks for camera, microphone, location, calendar and contacts itself. | `desktop/mac/bridge.swift`, `desktop/mac/ops/` |
| **A tool library with a copyleft licence.** | `openpgp` (LGPL) is not in the JS bundle. It is a separate file, `public/tools/openpgp.min.mjs`, loaded on first use. A licence check fails the build if another LGPL package reaches the bundle or if a package is not permissive. | `scripts/tools-licences.mts`, `docs/tools/THIRD-PARTY.md` |
| **Someone holding the unlocked phone.** | "One app only" mode shows a single app. With an exit code, Settings needs the code, or Face ID, fingerprint or the phone passcode. On Android the screen is also pinned. | `src/utopia/lock.ts` |
| **Another app on the same device.** | Each app has its own data. It reads another app's data only if that app lists the key in `shares` and you allowed the reader. Reads are read-only. | `linked()` in `src/utopia/home.ts` |
| **Apps acting on each other.** | Workflows move items between apps only when you switch on both apps, and a loop stops after a few hops. | `packages/runner/flows.ts` |
| **A crafted file that hangs or crashes.** | Component count is capped, paths and values are checked, and computed errors are contained. Tests press every button of every catalog app. | `check()`, `test/apps.test.tsx` |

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
- Secrets (AI key, sync code, connected accounts) are kept per platform. iPhone and Android: the Keychain or Keystore, this device only, unlocked only. Web: AES-GCM under a non-extractable key held in IndexedDB. A copied localStorage or disk image holds no plain value, but code running in the page can still ask the browser to decrypt. Where IndexedDB or WebCrypto is missing (some private modes), the web build falls back to plain localStorage. The Mac app's Keychain ops exist, but nothing calls them yet: the Mac app uses the web build's storage.
- Anyone who has the sync code can read and change your synced data. Treat it like a password.
- The sync relay can delay or withhold data, and can show you an older copy. It also sees that cells changed, and how large the blob is, but not their content.
- Sync keeps a timestamp per cell and per deletion. Stored content only grows: there is no compaction yet.
- Edit times come from each device's own clock. A device with a wrong clock can win or lose a conflict it should not. Utopia does not check clocks.
- A conflict is settled by the newer edit and the older one is dropped. Utopia lists what this device lost for 90 days (20 at most), on that device only. Locked apps' conflicts say where, never what.
- A device on an older Utopia cannot sync with newer ones until updated. The old build's own error text cannot be changed.
- Sign-in sheets and MCP calls on the web go through the page's browser, or through your relay's `/fwd` if you turned it on. The relay then sees the call in the clear. `/fwd` does not check what a public name resolves to.
- Mac bridge handlers for Bluetooth, contacts, calendar, location, Spotlight and Touch ID compile, but have not been run on a real Mac: unverified at runtime. Calendar events ignore repeat rules.
- The Mac `unlock` op asks for Touch ID or the Mac password (LocalAuthentication). What it protects is the app lock, not the Mac.
- The openpgp asset is loaded from the app's own files. On phones, whether the tool host can fetch it is unverified.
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
