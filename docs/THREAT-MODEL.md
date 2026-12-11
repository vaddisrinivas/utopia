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
| **A curious or malicious sync relay.** | Sync data is encrypted on the device with AES-GCM. The key comes from the sync code (PBKDF2-SHA256) and never leaves the device. The relay sees a random space id, a revision number and ciphertext. Tampered data fails to decrypt. | `src/utopia/sync.ts` |
| **Someone holding the unlocked phone.** | "One app only" mode shows a single app. With an exit code, Settings needs the code, or Face ID, fingerprint or the phone passcode. On Android the screen is also pinned. | `src/utopia/lock.ts` |
| **Another app on the same device.** | Each app has its own data. It reads another app's data only if that app lists the key in `shares` and you allowed the reader. Reads are read-only. | `linked()` in `src/utopia/home.ts` |
| **Apps acting on each other.** | Workflows move items between apps only when you switch on both apps, and a loop stops after a few hops. | `packages/runner/flows.ts` |
| **A crafted file that hangs or crashes.** | Component count is capped, paths and values are checked, and computed errors are contained. Tests press every button of every catalog app. | `check()`, `test/apps.test.tsx` |

## Known limits

These are high level on purpose.

- Unsigned apps are not pinned to a publisher. Signing is optional, and the consent screen says when an app is unsigned.
- Consent is per app. An update that stays within what you allowed does not ask again.
- Your AI key, sync code and other secrets are held in the app's local storage, not in a hardware-backed store.
- Anyone who has the sync code can read and change your synced data. Treat it like a password.
- The sync relay can delay or withhold data, and can show you an older copy.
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
