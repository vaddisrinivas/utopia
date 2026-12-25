---
title: Custom Builds
summary: Make your own build on this machine from one profile file: pick platforms, leave features out, limit what it can reach, lock controls, and sign the result.
---

# Custom Builds

`npm run build:custom` makes a build of Utopia from a **profile**: one JSON file in `profiles/`. It runs on your machine with the same scripts a release uses (no EAS, no cloud build, nothing uploaded), and signs what it makes with your own key.

A profile can only **take things away or add options Utopia declares**. It cannot switch off signing or encryption, and it cannot grant a permission: the prompt an app shows before using the camera stays. `controls.deny` can only lock a permission *off*.

## Use it

```bash
npm run build:custom -- --profile profiles/family.json --dry-run   # validate and print the plan; builds nothing
npm run build:custom -- --profile profiles/family.json             # build, sign, write dist-custom/family/
npm run build:custom                                               # no profile: asks for a preset, platforms and what to leave out
```

Presets in `profiles/`: `full` (everything), `minimal`, `family` (kids: no AI, no network, locked controls), `offline-only` (nothing leaves the device), `enterprise` (your relay and catalog pinned). Copy one and edit it; `profiles/profile.schema.json` gives your editor completion and errors.

Each run: 1. validates the profile; 2. shows what is in, what is out, limits, controls and what the bundle drops; 3. builds each platform (`android-apk`, `android-aab`, `ios`, `mac-dmg`, `web`; Windows isn't supported); 4. writes `dist-custom/<name>/` with the artifacts, `manifest.json` (signed), `SHA256SUMS` and `SHA256SUMS.sig.json`. While it runs, `brand.json` is swapped for the profile's version and put back afterwards, even on failure; a leftover `brand.json.custom-build-original` stops the next run rather than overwrite anything.

## What a profile says

| Section | What it does |
| --- | --- |
| `platforms` | what to build |
| `features` | an allow-list per group; leave a group out to keep all of it. `natives`: ble, nfc, health, voice, widgets, nearby, location, contacts, calendar, camera, biometrics. `sync`: nearby, peers, relay, nostr, folder. `ai`: claude, openai, gemini, openrouter, device, custom. `connectors`: ids |
| `apps` | `starters` (on the home screen at first run) and `allow` (only these can be installed) |
| `limits` | `egress` hosts the app may reach, `storageMB` per app's data, `maxApps`, `aiPerDay`, `actionsPerRun`, `fileKB` (largest app file) and `bridgeKB` (largest message from an embedded page); the last two can only be lower than the stock limits |
| `controls` | `deny` permissions, `relays` and `sources` (catalogs) pinned, `hide` screens, `solo` or `lock` to one app |
| `branding` | `brand.json` fields for this build (name, ids, scheme, domain), plus `locale` (the language a new install opens in; a code Utopia has, like `fr`) and `relay` (the sync relay a new install starts with; a bare host means https; it must be in `controls.relays` and `limits.egress` when those are set). OAuth and push ids are never in the repo: set them here, or leave them out |
| `extensions` | reserved for 3.0 billing and OAuth sign-in. Public settings only: keys that look like a secret, password or token are refused, because this section is copied into the app |

`locale` and `relay` ride in the signed manifest as `defaults` (`packages/net/build.ts`). A new install opens in `locale` instead of the phone's language (`lang()` in `src/shell/strings`) and Settings fills in `relay` when sync is off (`defaultRelay()` in `packages/device/bundle.ts`); both are only starting points, so a language or sync relay the person chose in Settings wins (a code made with Share still goes through the build's relay), and a build without them behaves as before. `fileKB` and `bridgeKB` are enforced where an app file is checked or opened and where the page bridge reads a message. A profile that leaves all four out builds exactly as before. A full small-company example is `profiles/example-small-company.json`.

## What leaving a feature out does

- **Config plugins** a phone feature needs are dropped, so its permission text is gone from the manifest.
- **Libraries** (nostr-tools, Bluetooth, NFC, health, speech) are replaced by an empty stand-in in the bundle (`scripts/off.cjs`), not hidden: `nostr-tools` is about 80 KB of a minified web bundle that otherwise wouldn't need it. The native code of a dropped module still links on Android and iOS.
- **The app enforces it at runtime** from the signed manifest compiled into it (`packages/net/build.ts`): left-out AI providers, sync transports, connectors and permissions refuse; `egress` stops every other host (connectors, AI, relays, catalogs); the limits apply. Settings › Diagnostics shows "Custom build: <name>" and what it allows.

## Signing and keys

- The manifest and `SHA256SUMS` are signed with `.utopia-key` (made on first use, like `scripts/sign.mts`; gitignored) or the file `UTOPIA_BUILD_KEY` points to. The key is read, never printed or copied.
- Store keys come from your environment exactly as for a release: `ANDROID_KEYSTORE` (+ passwords, alias), `APPLE_TEAM_ID`, `MAC_SIGN_IDENTITY`, `MAC_NOTARY_PROFILE`. Without them the scripts build with the debug key, ad hoc, or unsigned, as `README` "Store-ready builds" says.
- Release APKs are minified and resource-shrunk (`expo-build-properties` in `app.json`). Prove one with `npm run apk:inspect -- <release.apk>`: no source maps or sources inside, and the JS bundle is Hermes bytecode, not text.
- A profile has no way to unsign a build.

## Checking a build

`shasum -a 256 -c SHA256SUMS` in the output folder. The app shows the signer's fingerprint; if the manifest inside was changed after signing, Diagnostics says "signature does not match" (what it says still applies, and it can only restrict).
