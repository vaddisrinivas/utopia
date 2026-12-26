# Release process

Back to the [maintainer guide](index.md). Why one gated release: [ADR 0015](../decisions/0015-one-release-after-device-checks.md).

## The gate

A release does not test: it ships a commit `scripts/mirror.sh` already proved. mirror.sh runs every check on this Mac (static checks, every test, the web build, the browser checks) and pushes the snapshot only if all pass; `release.yml` refuses a tag unless its commit has a `Mirror-Of` trailer, is on `main`, names in `Tools-Of` a commit of the `tools` branch, and GitHub's own CI run on that exact commit passed ([ADR 0152](../decisions/0152-a-release-needs-a-passed-ci-run.md)); it builds with that tools commit. Its run summary lists the last changes to the owner-only files; set required reviewers on the `release` environment so publishing waits for that approval. Before a release, also run the device checks locally (`scripts/devices/ios.sh`, `android.sh`, `mac.mts`; [device matrix](devices.md)).

The tool pack imports its byte helpers (`b64`, `unb64`, `utf8`, `hex`) from `packages/tools/kit.ts`: that export list is a public surface, so a util cleanup on `master` keeps it.

Core is gated by `docs/decisions/core-allow.yaml` ([ADR 0090](../decisions/0090-core-ratchet.md)): owner-only entries per lane, a `src` line ceiling that only ratchets down (`docs/roadmap/prep/merge-lane.sh` lowers it after a merge that shrank core). `size:code` in the gate fails a raise without an owner entry.

## One command

`scripts/release.sh vX.Y.Z --dry` runs build:web, vitest, bundle:check and `pregate --fast` in parallel, then the mirror dry run; it prints PASS/FAIL/SKIP per stage with the first error and records the HEAD sha in `~/.cache/release/<tag>.json`.
`scripts/release.sh vX.Y.Z --go` refuses unless that dry run passed on the same HEAD, the tree is clean, and `package.json`/`app.json` say the version. It prints each external action first, then: `mirror.sh master --push`, waiting for CI on the snapshot, annotated tag on the snapshot and push of that tag, `gh workflow run release.yml --ref main -f tag=`, `gh run watch --exit-status`, `scripts/release-ios.sh` (a failure warns, does not block), then a read-only curl of `apps.thetechcruise.com` for the version (`RELEASE_LIVE_URL` overrides).
`scripts/release.sh vX.Y.Z --web` releases the web app and the phone updates only: no tag, no installers. It needs the same passing `--dry` (no skip), then: `mirror.sh master --push`, CI on the snapshot, an `expo export` of that commit, `scripts/update.mts` through the `agent-env` wrapper into `~/Projects/utopia-updates` (branch `updates`, cloned if missing) dated against the newest installer on GitHub, commit and push of that branch, `pages.yml`, and a live check: `version.json` shows the version and both manifests and every file they name match byte for byte. A re-run resumes at the failed step.

Which gate (the owner's choice): a patch release (`x.y.Z`, Z above 0) holds bug fixes only and goes out with `--fast`; a `x.y.0` release takes the full gate, `--dry` then `--go` or `--web`, and `--fast` refuses it.
`scripts/release.sh vX.Y.Z --fast` is `--web` without the dry run and without waiting for CI: full CI runs after the release (the owner accepts that), and it prints the run to watch and the rollback command. It refuses a change since the last deployed release to a dependency, the native config or the `!` paths of `scripts/release-fast-refuse.txt` (phones could get JavaScript needing native code they lack), and warns, and goes on, for the rest listed there (storage, sync, keys, signing, release and CI code). Typecheck, the tests related to the changed files and the phone export run together; `mirror.sh` runs with `MIRROR_FAST`, which keeps the scans, brand check, size and contract checks, core guard, freeze check, audit and tools overlay, and lists what it left out in the snapshot message.
`scripts/release.sh vX.Y.Z --rollback` publishes the source deployed before this one (the successful `pages.yml` and `release.yml` runs, not whatever `main` holds) again as a new snapshot on top (no force-push), exports it in a throwaway worktree, signs it with today's date (phones take only newer dates) and deploys. It refuses when the refused list differs between the two, since older code must not meet newer data. `RELEASE_ROLLBACK_TO=<source sha>` names the source by hand.

Two opt-ins for one run, never a default. `RELEASE_OWNER_SKIP="<reason>"` (the owner's choice): `--go` needs no passing `--dry` (and records none), and `mirror.sh` does not run the unit tests or the three browser steps; each prints `SKIP: <step> (owner's decision: <reason>)`, and the public snapshot message lists them with the reason. Every other check still runs, and `--go` still waits for CI. `RELEASE_STOP_BEFORE=tag`: `--go` stops after CI passed; a re-run without it resumes. The snapshot message is public and lists commit subjects (keep a skip reason neutral too): `MIRROR_PLAIN_SUBJECTS="<sha> <sha>"` lists those commits as `fix: a stricter check`; a sha it would not list stops the run.
A re-run on the same HEAD resumes after the last done step (dispatched run id and pushed snapshot are reused); after a new commit every publishing step runs again, and a tag already on another commit stops the run. Never force-pushes, never merges; gh uses its own login. Test: `test/release-script.test.ts` (stubs only).

## Merging lanes

- `scripts/merge-lane.sh <ID> "<title>"` (the `docs/roadmap/prep/merge-lane.sh` wrapper calls it) merges one lane and always ends with `MERGED <sha> <subject>` or `NOT MERGED: <reason>`, checked against `git log master`; exit 0 only on MERGED.
- `lane.sh merge` squashes into a temp worktree, regenerates every generated file, then runs `scripts/merge-integrate.sh` BEFORE the commit: generators in `--check`, `contracts:check`, `size:code`, and the guard tests (skills, sys-lazy, presets, retired, features, families, levels, parity, spec-coverage, discover, targets). First failure aborts, main checkout untouched.
- `MERGE_BUNDLE=1` adds the web build, `bundle:check` and the startup-bundle test on the regenerated tree (bundle budgets are measured only there).
- Budgets are never auto-raised: a lane over by <=1% gets `raise by N, why?` printed; the owner edits `size-budget.json` / `bundle-budgets.json`. The src ceiling still ratchets down after a merge.
- `scripts/pq-doctor.sh` sets pueue to 4 parallel and prints `pueue kill <id>` for jobs running >30 min at no CPU or stuck on `tail -f --pid`.

## Steps

1. Raise `version` in `package.json` and `app.json`, plus `ios.buildNumber` and `android.versionCode`; publish it with `scripts/mirror.sh master --push`.
2. Merge to the code branch (`master` locally, `main` publicly: see the mirror below).
3. Push a tag `vX.Y.Z` matching `app.json`'s version on that commit. `release.yml` then:
   - **gate:** fails at once, with the reason, if mirror.sh did not push the commit or the tag differs from `app.json`'s version; uses the tools commit that tag's CI run tested (the `tools-sha` artifact CI's `pin` job uploads), not the `tools` branch as it is now, and fails if that artifact is missing (re-run CI on the commit);
   - builds, in parallel: the web app (deployed to GitHub Pages with the signed catalog from the `apps` branch), the Android APK and AAB (signed with the upload key; the Android job fails if its secrets are missing), the Mac DMG (ad-hoc signed unless a Developer ID is set) and the CycloneDX SBOM;
   - **smoke-tests each artifact** (`scripts/smoke-release.sh`): the APK parses as the right app and version and verifies under signature scheme v2/v3, the AAB is intact, the DMG mounts with the right version and a valid signature, the live site answers with its service worker and tool pack index. Installing and launching on devices was the device matrix's job on CI, for this same commit;
   - **native smoke** (`scripts/native-smoke.sh ios <Utopia.app>` / `android <signed.apk>`, emulator or simulator only): opens My Day, Food, Habits, Business Card, Money, Notes, Showcase and Workspace by `<scheme>://app/<id>` (scheme from brand.json), saves screenshots to `~/.cache/utopia-shots/native-smoke/`, fails on "This app couldn't open" (idb if installed, else tesseract OCR). Run it before tagging. On iOS it seeds consent (`utopia:grant:<id>` in the app's expo-sqlite store) so each app itself is shot, not its Allow page. iOS needs a Release simulator build (embeds the JS bundle; Debug needs Metro) with `-destination "generic/platform=iOS Simulator"` (not `-sdk`, the watch target needs the watchOS SDK); apps open one after another by deep link, so a loop when a second app opens over the first shows up here. The watch target only compiles against the watchOS SDK: a plain generic iOS Simulator build of the `UtopiaWatch` scheme fails with "no such module WatchKit" and is the wrong destination; build the `Utopia` scheme (it embeds the watch app), or `UtopiaWatch` with `-destination "generic/platform=watchOS Simulator"`.
   - scans the files (`scripts/scan-release.sh`), writes `SHA256SUMS` (signed keyless with cosign), attests every file (SLSA), adds the tool pack this version shipped with (`*-toolpack.tar.gz`, `toolpack-compat.json`), and publishes the GitHub release.
5. Check the live site, install the APK, open the DMG.
6. The Windows and Linux app (`desktop/tauri`, [ADR 0054](../decisions/0054-tauri-for-windows-and-linux.md)) is built by the manual `desktop.yml` workflow (`gh workflow run desktop.yml`): NSIS, MSI, deb, rpm and AppImage as artifacts, unsigned, no updater. Locally on a Mac, `npm run build:editor && npx expo export -p web && cd desktop/tauri && cargo build` needs Rust 1.92 or newer; `UTOPIA_AT=x,y` puts its window on a virtual display. Not yet attached to the release.
7. Headsets ([ADR 0056](../decisions/0056-native-headsets.md)): Vision Pro runs the iPad build; the Android APK runs as a window on Galaxy XR and Quest. `UTOPIA_HEADSET=1` before the Android build adds the SceneCore scene view and sets minSdk 34. Not in the release workflow.
8. iOS is built on a Mac with `scripts/release-ios.sh` ([store checklist](../STORE-CHECKLIST.md)); nothing uploads to a store automatically. There is no EAS.

## Verify a release

For a file `Utopia-X.Y.Z.apk` (or any asset) and the repository `OWNER/REPO` (`brand.json`'s `repo`):

```bash
sha256sum -c --ignore-missing SHA256SUMS
cosign verify-blob --bundle SHA256SUMS.sigstore.json \
  --certificate-identity-regexp '^https://github.com/OWNER/REPO/.github/workflows/release.yml@' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com SHA256SUMS
gh attestation verify Utopia-X.Y.Z.apk --repo OWNER/REPO
```

The first line checks the files against the list, the second that GitHub's release workflow, and no one else, signed the list, the third that the file was built by that workflow from that repository (SLSA provenance). Only the Android build, the Mac app and the iOS app are not reproducible byte for byte yet (Gradle, Xcode and signing add timestamps and keys); the web build and the tool pack are, and the weekly `Reproducible` workflow checks it.

## Signing inputs

All empty by default. Unset, the iOS and Mac scripts still build (unsigned or ad-hoc) so you can check them; the Android script and CI job stop instead: a release is never signed with the public debug key (debug builds still are).

| Script | Output | Signs when you set |
| --- | --- | --- |
| `scripts/release-android.sh` | `dist-native/android/Utopia.aab`, `.apk` | `ANDROID_KEYSTORE`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` |
| `scripts/release-ios.sh` | `dist-native/ios/Utopia.xcarchive`, `.ipa` | `APPLE_TEAM_ID`; `IOS_EXPORT` (`app-store-connect`, `release-testing`, `debugging`) |
| `scripts/mac.sh` | `dist-mac/Utopia.dmg` | `MAC_SIGN_IDENTITY`; with `MAC_NOTARY_PROFILE` also notarised and stapled |

In CI the Android keystore comes from the `ANDROID_KEYSTORE_BASE64` secret and its three companions. The Android job runs only when the repository variable `ANDROID_RELEASE` is `on`; until then a release ships web, Mac and the tool pack without an Android build. With the variable on and a secret missing, the job fails with a message naming the four secrets: a release is never signed with the debug key. When the variable `ANDROID_CERT_SHA256` (the app-link fingerprints) is set, the job also fails on an APK signed with a key it does not list, so list the upload key's.

### Create the upload keystore and set the secrets (owner, once)

1. Make the key on your own machine, outside the repo, and back it up (losing it means you can't ship updates): `keytool -genkeypair -v -keystore upload.jks -keyalg RSA -keysize 2048 -validity 10000 -alias upload`. Pick a password when asked; never put it in the repo.
2. Set four repository secrets (Settings › Secrets and variables › Actions, or `gh secret set NAME`): `ANDROID_KEYSTORE_BASE64` (the `.jks` file, base64-encoded: `base64 -i upload.jks | gh secret set ANDROID_KEYSTORE_BASE64`), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` (`upload` above) and `ANDROID_KEY_PASSWORD`.
3. Tag as usual. For a local build set `ANDROID_KEYSTORE` (the path) and the other three, then run `scripts/release-android.sh`.

### Users of the 2.2.0 APK (debug-signed)

The 2.2.0 APK was signed with the public Expo debug key. Android refuses an update signed by a different key, so those users must back up, uninstall and reinstall:

1. In the old app: **Settings → Data → Backup → Back up now** to a file or account that is not inside the app ([Your Data, Backup and History](../guide/data-backup.md)). Keep the sync code safe too: the backup's sealed keys need it.
2. Uninstall the old app (this erases its on-device data), install the new APK.
3. In the new app: **Settings → Data → Restore** from that backup, or join with the sync code.

Say so in the release notes of the first properly signed release.

## Smoke and Cloudflare
The publish job smokes the live site (`scripts/smoke-release.sh site`). GitHub runner traffic gets HTTP 403 from Cloudflare bot rules (v2.8.0, run 50587468250), so with a custom domain the job sets `SMOKE_ORIGIN_HOST` (resolved at run time from `<owner>.github.io`, each Pages IP tried until one answers 200; `SMOKE_ORIGIN_IP` overrides) and curl connects there with the real Host and cert: Cloudflare never sees it, and 5xx or a missing `sw.js` / tool pack index still fail.
- A 403 with `server: cloudflare` fails as "bot protection ... NOT an outage"; any other status says "real failure".
- Optional (b): if the origin is not Pages, add a Cloudflare WAF skip rule matching a secret header, and set the repo secret `SMOKE_HEADER` to `Name: value` (the owner picks both; no value lives in the repo). It is sent only when set.
- `scripts/release.sh --dry` runs the same script against `dist/` served locally (`scripts/smoke-local.sh`, stage `smoke-site`).
- NOT verified on GitHub: the workflow itself has not run with this change.
- Publishing the assets of an already tagged release is the owner's step (it needs the repo's Cloudflare rule or secret and publishes publicly): `gh workflow run release.yml --ref main -f tag=vX.Y.Z`, then `gh run watch --exit-status`; the `publish` job is green when the origin smoke and `gh release create` both pass.

## When a tagged release fails in CI

Never force-move a tag. `release.yml` builds the tag's own commit, so dispatching it again (`gh workflow run release.yml --ref main -f tag=vX.Y.Z`) helps only when the fault was passing or is in the workflow file (fix that on `main` first); a fault in the code needs a new version number. A red CI run comes before the tag: commit the fix, run `--dry` and `--go` again. The Android build on a hosted Linux runner needs swap, a 2 GB Kotlin daemon and a single architecture (arm64) or the Skia C++ build is killed; the workflow already does this.

## Mirror to public main

Day-to-day work happens on a local branch with full history. The public repository carries a snapshot on `main` and the signed catalog on `apps`. To publish a snapshot without the private history:

1. Make a commit whose tree is the code branch's tree and whose parent is the public `main`: `git commit-tree <branch>^{tree} -p origin/main -F message.txt`.
2. Push that commit to `main` only after the history scan above. Quote the refspec in zsh.
`scripts/mirror.sh` does steps 1 and 2: it scans the tree (gitleaks, email addresses, brand), lists the local commits since the last snapshot (its `Mirror-Of:` trailer) and, with `--push`, pushes. CI, CodeQL and the security scan run on every snapshot.
   The script finds the latest snapshot on `main` (any commit with a `Mirror-Of:` trailer, not just the tip), always runs the static checks (so the branch must be the checked-out one) and refuses when `main` holds commits that are not snapshots, since the next snapshot would erase them: bring such a commit into the branch first (or `MIRROR_ALLOW_FOREIGN=1` to overwrite it on purpose).
3. A snapshot push does not release anything. The web app and the artifacts update only through a `vX.Y.Z` tag and `release.yml`. Releases are cut by tag only: there is no release-please, because snapshot subjects (`Snapshot abc1234: 3 changes`) are not Conventional Commits, so it never found anything to release; the version is raised by hand (Steps, 1).

The apps catalog is published separately by `scripts/publish.mts` from a machine holding the signing key: [ADR 0016](../decisions/0016-apps-on-their-own-branch.md). Never make a private apps repository public without a deliberate decision.

Games are published the same way to their own branch, `games` ([ADR 0024](../decisions/0024-games-on-their-own-branch.md)). Make a checkout of that branch as its own folder, then publish into it from the code repo:

```sh
git worktree add ../utopia-games games   # first time only; see below if the branch doesn't exist yet
npx tsx scripts/publish.mts ../utopia-games --kind games
```

Check the output, then `--push` (private remotes only) or push `games` yourself. The Pages workflow checks the `games` branch out into `public/catalog-games`. Until the first publish it is skipped and Discover lists no games from the web build. The first publish needs the signing key, so only the owner does it: create an orphan branch (`git worktree add --orphan -b games ../utopia-games`), publish into it, commit and push `games`.

After a branch or worktree is merged, `scripts/clean-merged.sh` lists the merged, clean worktrees and branches; `--apply` removes them (unmerged, dirty or locked ones stay).

## iPhone and iPad (no developer account)

`scripts/release-ios.sh` on a Mac, with no `APPLE_TEAM_ID`, makes `dist-native/ios/Utopia-unsigned.ipa`. Attach it: `gh release upload vX.Y.Z Utopia-X.Y.Z-ios-unsigned.ipa`. People install it with SideStore or AltStore (on the device) or Sideloadly (from a computer), which sign it with their free Apple ID; it lasts 7 days and SideStore re-signs it by itself. It is not in `SHA256SUMS`, which CI signs before it is attached.

## TV builds (Apple TV and Android TV)

`npm run build:tv -- ios|android [--build]` makes a TV build in `.tv-build/` (`--dir` to choose): a copy of the repo whose `react-native` is `react-native-tvos@0.88.1-0` ([ADR 0055](../decisions/0055-react-native-tvos.md)), prebuilt with `EXPO_TV=1`. The working tree and the phone release never use the fork. When `react-native` moves a patch or a minor, check `npm view react-native-tvos dist-tags` and change `TVOS` in `scripts/tv.mts`. The tvOS build is not part of `mirror.sh` or the release tag: it compiles (`xcodebuild -sdk appletvsimulator`), but needs the tvOS simulator runtime or an Apple TV to run it. The Android TV build installs on the `utopia-tv` emulator (`scripts/tv-check.mts`).

## Checking AR (modules/utopia-ar)

The native AR views compile in CI-less local builds (`./gradlew :utopia-ar:compileDebugKotlin`, `xcodebuild -scheme UtopiaAr` for the simulator) but ARKit and ARCore only run on hardware or the ARCore emulator, so check by hand before a release:

- iPhone or iPad (A12 or newer): open an app with an `ARScene`, tap View in your room, allow the camera, move until the coaching overlay goes, tap a floor: the scene stands at real size; drag, twist and pinch it; tap a node with an `onTap`; with `images`, point at the printed picture.
- Android phone with ARCore: same steps; on a phone without Google Play Services for AR the button still shows and the view offers the install.
- Android emulator: create an AVD from the `android-36` `google_apis_playstore` image with the Virtual Scene camera as back camera (AVD Manager, Show Advanced Settings, Camera Back: VirtualScene), start it, install Google Play Services for AR from the Play Store, then run the steps above (move with Alt and the mouse, WASD).

## After the release

Update the README's roadmap if something shipped, add a decision record for anything non-obvious, and check the nightly [Devices](ci.md#devices) run.

After a publish, `scripts/verify-live.sh <site url>` checks the Notes editor page and that the CSP has no eval, then lists the first-hour screenshots to take at 390x844, 844x390 and desktop.

## Signing the bootstrap manifest

`npx tsx scripts/bootstrap-sign.mts` writes `bootstrap/manifest.json`; with `BOOTSTRAP_SIGN_KEY` (hex ed25519 secret) set it also signs the file hashes. Until `releaseKey.pinned` in `packages/device/bootstrap.ts` holds the matching public key, an unsigned manifest boots with a warning; once pinned, a manifest not signed by that key is refused.

## Local usage counts

`@utopia/obs/usage` keeps per-day open counts per app and the first-app time on the device, off by default and with no network code. The person exports it by hand with `exportUsage()`. Whether to wire a Settings switch (and whether this fits "no telemetry") is the owner's decision.

## Landing the seven new tool families (TOOLS2)

The seven families (document, speech, planning, geo, simulation, compose, music) are 8 commits on the local `tools` branch (tip `0c9a155f8`), 39 files, all under `packages/tools`, `scripts/build-tools.mts`, `scripts/tools-licences.mts` and `test/`. They apply to `origin/tools` only: `master` carries just `packages/tools/list.json` and the catalog (ADR 0017), so there is nothing to merge here. After the owner pushes `tools`: check out `TOOLS_REF=origin/tools npm run tools:dev`, run `scripts/build-tools.mts`, regenerate `packages/tools/list.json` and the catalog, and let CI's `pin` job record the new tools commit. `translate.text` and background removal belong on the `tools` branch as families that load their weights through `packages/ai/modelrunner.ts` (ADR 0039); neither exists on the branch yet.

`release.sh`, after the release, asks the live site for `version.json` (written by `scripts/pwa.mjs`). `release-android.sh` moves an `android/` folder of another version to `~/.Trash` and makes it again.
