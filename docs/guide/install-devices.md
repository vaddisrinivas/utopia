---
title: Install on a TV, a watch or a car
summary: How to put Utopia on Android TV, Wear OS, Apple Watch and Android Auto, step by step.
---

# Install on a TV, a watch or a car

Utopia's phone build carries the TV, watch and car parts. This page says how to get each onto the device. What each one does is on [Devices](devices.md) and [Cars](cars.md).

| Device | What you install | Needs |
|---|---|---|
| Android TV, Google TV | the Android app itself | a TV with developer options, or a store listing |
| Wear OS watch | the Wear app (`wear` module), same app id and key as the phone app | Utopia on the paired Android phone, Wear OS 3 or newer |
| Apple Watch | comes inside the iPhone app | Utopia on the paired iPhone, watchOS 10 or newer |
| Android Auto | nothing: the phone app shows up in the car | Android Auto on the phone |
| Apple TV | build it on a Mac: `npm run build:tv -- ios --build`, then run it from Xcode (ADR 0055); or AirPlay a phone, iPad or Mac running Utopia with `?tv=1` | |
| Any browser, TV browser included | nothing: open the web address, add `?tv=1` on a TV | |

## Without a store account

No Apple or Google account is needed (ADR 0081).

**Android phone.** Build a signed APK: `ANDROID_TASKS=assembleRelease scripts/release-android.sh` (check inputs first with `scripts/release-android.sh --dry-run`). It writes `dist-native/android/<name>.apk` and `SHA256SUMS`. Install it three ways:

- Direct: send the APK to the phone, open it, allow installs from that app.
- Obtainium: attach the APK to a GitHub release, then add the repository address in Obtainium; it checks for updates itself.
- F-Droid: put the APK in a self-hosted repo (`fdroid update`), add that repo's address in the F-Droid app.

Always sign with the same key, or updates are refused.

**iPhone.** Easiest: open the web address in Safari, tap **Share → Add to Home Screen**. For the native shell without a developer account, run `scripts/release-ios.sh` without `APPLE_TEAM_ID`; it makes `Utopia-unsigned.ipa`, which SideStore, AltStore or Sideloadly sign with a free Apple ID (renewed every 7 days).

What the PWA cannot do on iPhone (the native shell can):

- Background sync and notifications while closed (web push is limited, and only for a home-screen app).
- Share-sheet target (share extension), widgets, Apple Watch app, Siri/Shortcuts.
- Contacts, health, Bluetooth and NFC bridges, folder access, secure storage in the Keychain.
- Storage that iOS will not evict after weeks unused.

## Build the Android app once

On a computer with the repository and Android Studio's SDK:

```bash
npx expo prebuild --platform android
```

```bash
cd android && ./gradlew :app:assembleRelease :wear:assembleRelease
```

This makes `android/app/build/outputs/apk/release/app-release.apk` (phone, TV, car) and `android/wear/build/outputs/apk/release/wear-release.apk` (watch). Both must be signed with the same key. The release workflow does this when `ANDROID_RELEASE` is on (see the maintainer's release page (`docs/maintainer/release.md`)); then the two APKs are on the release page and you can skip this step.

## Android TV and Google TV

1. On the TV: **Settings → System → About**, press **Android TV OS build** seven times. Then **Settings → System → Developer options → USB debugging** (or **Network debugging**) on.
2. Find the TV's address: **Settings → Network & Internet → your network**.
3. From the computer, on the same network:

```bash
adb connect TV_ADDRESS:5555
```

```bash
adb -s TV_ADDRESS:5555 install -r android/app/build/outputs/apk/release/app-release.apk
```

4. Accept the prompt on the TV. Utopia appears in the TV's apps row with its banner. Move with the remote's arrows, the centre button opens, **Back** goes back.

Without a computer: copy the APK to a USB stick, open it with a file manager app on the TV, and allow that app to install apps when the TV asks.

## Wear OS watch

1. Install Utopia on the paired Android phone first, and open it once.
2. On the watch: **Settings → System → About → Versions**, tap **Build number** seven times. Then **Settings → Developer options → ADB debugging** and **Wireless debugging** on. **Pair new device** shows an address and a pairing code.
3. From the computer, on the same Wi-Fi:

```bash
adb pair WATCH_ADDRESS:PAIR_PORT
```

```bash
adb connect WATCH_ADDRESS:PORT
```

```bash
adb -s WATCH_ADDRESS:PORT install -r android/wear/build/outputs/apk/release/wear-release.apk
```

4. On the watch, open **Utopia** (your day) or **Controller** (live games). Add the **Utopia** tile from the tiles list, and the complication from a watch face's edit screen.

The watch app talks only to the phone app with the same id and key: a debug phone build and a release watch build won't see each other.

## Apple Watch

The watch app is a target inside the iPhone app, so it installs with it.

1. On a Mac with Xcode:

```bash
npx expo prebuild --platform ios
```

```bash
open ios/Utopia.xcworkspace
```

2. In Xcode, choose your team under **Signing & Capabilities** for both the app and the **watch** target.
3. Plug in the iPhone (paired with the watch), pick it as the run destination, and **Run**. Xcode installs the watch app on the paired watch too.
4. If it doesn't appear: on the iPhone, open the **Watch** app → **My Watch** → **Utopia** → **Show App on Apple Watch**.

A TestFlight or App Store build carries the watch app the same way: install Utopia on the iPhone and the watch offers it.

## Android Auto

Install the Android app on the phone, turn on **Use in cars** in **Settings → Modes** (it is off by default), then plug the phone into the car or connect wirelessly. Utopia then shows in the car's launcher. For a test without a car, install **Android Auto** and the Desktop Head Unit from Android Studio's SDK Manager, then:

```bash
adb forward tcp:5277 tcp:5277
```

```bash
$ANDROID_HOME/extras/google/auto/desktop-head-unit
```

Android Auto shows apps that aren't from the Play Store only when **Unknown sources** is on in its developer settings: open Android Auto's settings, tap **Version** ten times, then turn on **Unknown sources** in the menu.
