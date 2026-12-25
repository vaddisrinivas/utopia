# Store checklist (owner)

Everything here is prepared, not submitted. No store account exists yet; the build scripts work without one and sign only when you set the values below. Nothing in this repo uploads to a store.

## 1. Decide once

- [ ] **Bundle ids.** `dev.utopia.app` (iOS and Android, `app.json`) and `dev.utopia.mac` (Mac, `ID` in `scripts/mac.sh`). Ids are permanent once a store has them; change them now if you want ones under a domain you own. The iOS share extension (expo-share-intent) gets `<id>.share-extension` and an app group `group.<id>`.
- [ ] **Version numbers.** `version` in `app.json` is what people see. Raise `ios.buildNumber` and `android.versionCode` before every upload.
- [ ] **Export compliance (iOS).** Sync encrypts with standard algorithms (AES-GCM, PBKDF2; apps are signed with ed25519; all from `@noble`). Decide the answer to Apple's encryption question, then set `ios.config.usesNonExemptEncryption` in `app.json` so each upload doesn't ask.
- [ ] **Privacy policy URL.** Both stores require one. The answers below are the content.

## 2. Accounts and secrets (yours; never in the repo)

| Platform | Get | Then set |
| --- | --- | --- |
| Android | A Google Play developer account; an upload keystore (`keytool -genkeypair -v -keystore upload.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload`), kept outside the repo and backed up | `ANDROID_KEYSTORE`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` |
| iOS | Apple Developer Program membership; Xcode signed in to that team; the App ID and app group registered (Xcode's automatic signing does this) | `APPLE_TEAM_ID` (optional `IOS_EXPORT`) |
| Mac | A "Developer ID Application" certificate in your keychain; an app-specific password stored with `xcrun notarytool store-credentials <profile>` | `MAC_SIGN_IDENTITY`, `MAC_NOTARY_PROFILE` |

## 3. Build (this machine only)

- `scripts/release-android.sh` → `dist-native/android/Utopia.aab` (Play) and `Utopia.apk` (sideload).
- `scripts/release-ios.sh` → `dist-native/ios/Utopia.ipa`. Upload it yourself with Transporter or Xcode's Organizer. An `ios/` folder left from another version or build number is made again first, and the build fails if the built app's version differs from `app.json`.
- `scripts/mac.sh` → `dist-mac/Utopia.dmg`, signed, notarised and stapled when both Mac values are set. Notarising sends the DMG to Apple's notary service; that is not a store upload.

- No account yet: `scripts/release-android.sh --dry-run` checks signing inputs; install paths (APK, Obtainium, F-Droid, PWA, SideStore) are in `docs/guide/install-devices.md`.

## 4. Privacy answers (App Store "App Privacy", Play "Data safety")

Suggested from the code as of 2026-12-08; confirm before you submit.

- **Collected by the developer: none.** No analytics, ads, crash reporting or accounts. No tracking (`NSPrivacyTracking` is false in `app.json`).
- **Stays on the device:** every app's data, photos, recordings, contacts and locations an app saves, AI keys and connector tokens (secure storage).
- **Leaves the device only when the person turns it on:** sync (end-to-end encrypted; the relay sees ciphertext only), folder sync to their own Drive/OneDrive/WebDAV, AI requests to the provider whose key they added, connectors to their own accounts, `fetch` to the hosts an app declares and the person allowed. None of these go to the developer.
- **Permissions and why** are the strings in `app.json` (iOS) and the `permissions` list there (Android); each is asked for only when an app the person opened uses it.
- **Health Connect (Android):** steps are read on the device for apps the person allows; Play asks for a declaration of that use.
- **Required-reason APIs (iOS):** declared in `ios.privacyManifests` in `app.json`; libraries ship their own manifests too. Check Xcode's privacy report on the archive (Organizer → Generate Privacy Report).

## 5. Store listing (you write these)

Name, subtitle, description, keywords, category (Productivity), age rating questionnaire, support URL, screenshots per device size (`test/e2e/screens.spec.ts` makes web ones), and for Play a feature graphic.
