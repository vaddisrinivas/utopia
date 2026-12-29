---
name: utopia-maintainer
description: "Use when the person asks you to release, tag, publish, deploy, run device checks, change CI or licences, review security or the threat model, or touch the sync format version. Everything here is high-risk: confirm before any push, tag, deploy or deletion."
layer: maintainer
index: release, device checks, CI, signing, licences, threat model, sync format versions (confirm before any push)
---

# Utopia, keeping it shippable (layer 4 of 4)

The maintainer owns what leaves the building: releases, the public mirror, signing keys, licences, security, and data formats that live on people's devices for years. Slow down: never push, tag, publish or delete without the owner's clear yes in this conversation, and say what will happen first.

## Release gate

One tested release, not per-change pushes. Everything stays on the local release branch (`RELEASE_BRANCH`, default `master`) until all planned work is done and the device checks pass on web, iOS, Android and Mac.

1. Bump `version` in `package.json` and `app.json`, plus `ios.buildNumber` and `android.versionCode` (README, "Releasing"). The tag must equal `v<app.json version>`: `release.yml` fails otherwise.
2. Green first: `npx tsc --noEmit`, `npm run lint`, `npx vitest run`, `npm run brand:check`, `npm run knip`, `npm audit --audit-level=high`, `npm run docs` clean (CI runs these).
3. Device checks on a Mac, as the owner, before tagging (they run headless or on a virtual display so the owner's screen stays free):
   - `scripts/devices/android.sh --profile modern --build` and `scripts/devices/android.sh --profile lowmem` (emulator AVDs; Maestro flows in `scripts/devices/flows`; `--phone <serial>` for a real phone via `scripts/devices/phone.sh`, only when the owner allows and only the one serial)
   - `scripts/devices/ios.sh --device "iPhone 17 Pro Max" --build` and `scripts/devices/ios.sh --device "iPad Pro 13-inch (M5)"`
   - `sh scripts/vmac.sh start && npx tsx scripts/devices/mac.mts --build` (Mac app on a virtual display; `sh scripts/vmac.sh stop` after)
   - Browser/E2E: `npm run e2e` (`test/e2e/`: os, device, shell, tabs, parity, screens, share, onebox). Screenshot review is an image diff against `test/baselines`; commit new baselines only for intended UI changes.
4. Public mirror: the public `main` is a snapshot, not the full history. `scripts/release.sh vX.Y.Z --dry` runs the gate and pushes nothing; `--go` then has `scripts/mirror.sh` scan the tree, make the snapshot and push it. Never publish the full private history, and never make the private apps repo public without an explicit decision.
5. `--go` goes on by itself: it waits for CI, tags the snapshot and starts `release.yml` (a pushed tag alone starts nothing), which runs `pages.yml` (web app on GitHub Pages) and builds the Android app and the Mac DMG into a draft release. Then run `--web` for the phone updates, check, and let the owner make the draft public. Without native changes there is no tag: `--fast` for fixes, else `--dry`, then `--web` (`docs/maintainer/release.md`). Android is signed with the upload key; if the `ANDROID_KEYSTORE_*` secrets are missing the Android job fails (never the debug key). The Mac app is ad-hoc signed. iOS is built locally with Xcode (no EAS).
6. If a tagged release fails in CI: never force-move the tag. If the fault was passing or is in the workflow file (fixed on `main`), run `gh workflow run release.yml --ref main -f tag=vX.Y.Z` again; a fault in the code needs a new version number. The Android job needs swap, a 2 GB Kotlin daemon and arm64 only, or the Skia build kills the runner.

`devices.yml` runs emulators and simulators on GitHub when started by hand; it does not block releases.

## CI

`.github/workflows/ci.yml` (push to main or master, PRs and each night): typecheck, brand check, lint, tests, audit, knip, web build, a guard that the parity debug screen does not leak into the Pages build, then Playwright browser checks against a static server and a local sync relay (`scripts/serve.mjs`, `scripts/relay.mts`). `release.yml`, `devices.yml`, `pages.yml` as above. Read failing logs with `gh run view <id> --log-failed` and fix the first causal error.

## Apps catalog and signing

`npx tsx scripts/publish.mts <dir> [--push]` signs each app (ed25519), writes `index.json`, `packs.json` and a README, commits, and `--push` pushes only to a private remote. The web build's catalog is `public/catalog` (`npm run catalog`). Devices pin the first publisher key seen per app id and refuse a different one; a changed signed app is refused. The publisher key `.utopia-key` never enters the repo (gitignored); the optional recovery key path is `UTOPIA_RECOVERY_KEY`. Rotation or revocation: `--rotate`, `--revoke` (`docs/guide/publisher-keys.md`). CI builds with a throwaway key.

## Licences

- The project is under PolyForm Noncommercial 1.0.0 (`LICENSE`); only the owner uses or licenses it commercially (`COMMERCIAL.md`). Contributions come under the CLA in `CONTRIBUTING.md`.
- Dependencies must be permissive. On the `tools` branch, `npx tsx scripts/tools-licences.mts [--sizes]` bundles the tools and fails on anything not MIT, ISC, BSD, Apache-2.0, MPL-2.0, CC0, 0BSD, Zlib, Unlicense, BlueOak or Python-2.0. GPL, AGPL and unknown never ship. LGPL is allowed only as a separate loaded file (`openpgp` in `public/tools/openpgp.min.mjs`), never in the JS bundle. Record third-party notes in `docs/tools/THIRD-PARTY.md`. Check before `expo install` of anything new.
- Never commit secrets: `*.key`, `*.jks`, `*.p8`, `*.p12`, `*.mobileprovision` are gitignored; no baked OAuth client ids (Settings fields stay optional).

## Threat model (`docs/THREAT-MODEL.md`, `SECURITY.md`)

Protected: the person's data, secrets (AI key, sync code), device features, and choices (installs, grants, publisher). Answers, in short: apps are data only with a static check and a gate on every native call (permission declared, `fetch` https to a declared host); links, files, QR and sources go through the same check and install gate; updates asking for more do not apply on their own; sync is end-to-end encrypted (AES-GCM, key from the sync code by PBKDF2) so a relay sees ciphertext, a random space id and a revision; OAuth uses PKCE; MCP calls pass size and time caps and the SSRF check; the Mac bridge answers only the app's own pages. Known limits (unsigned apps, per-app consent, a sync code is a password) are listed in the threat model; keep it true when behaviour changes. Report vulnerabilities through GitHub private vulnerability reporting, never public issues. Any change that widens what an app, relay, link or MCP server can reach needs a threat-model line and a test.

## Sync and data format versioning

- Sync content on the wire starts with a tag and carries a version. A version refuses what is newer ("Another of your devices uses a newer Utopia. Update this device to sync with it.") and what was written before 2.8.8 ("made by an older Utopia"); either stays untouched. What the last release wrote is taken in and written anew (`packages/runtime/session/sync.ts`, `packages/runtime/session/crdt.ts`; `docs/maintainer/sync-format.md`).
- Never change the encryption, the additional data (`spaceId:rev`) or tags in place: add a new tag, read what the last release wrote, and test round trips (`test/crdt.test.ts`, `test/recovery.test.ts`, `test/everywhere.test.ts`).
- The app format: `v: 1` in the `utopia` block and `LEVEL` (a whole number) in `packages/spec/src/format.ts`; apps declare `needs` / `wants` features so an older Utopia refuses or degrades with one message. An app's saved data is versioned by `dataVersion` and data-only `migrations`. Never rename an existing key or op; add new ones, and list them in `docs/reference-text.yaml`. `npx tsx scripts/format.mts --capabilities` lists feature names.
- Backups and folders stay readable plain files; locked apps and secrets are sealed. A change that makes an old backup unreadable is a breaking change: block it or write a migration with a test.

## Maintainer checklist before saying "ready"

Tests, types, lint, knip, brand and docs checks green; device matrix passed on this build; licence check passed; threat model and docs updated for any change in what is exposed; version bumped consistently in four places; mirror scanned for personal data; owner's explicit yes to push, tag and deploy.
