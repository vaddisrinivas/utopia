# Release process

Back to the [maintainer guide](index.md). Why one gated release: [ADR 0015](../decisions/0015-one-release-after-device-checks.md).

## The gate

Do not tag until every item passes on the current commit:

1. `npm run typecheck`, `npm run lint`, `npm test`, `npm run knip` are green (CI runs them on every push).
2. `npm run docs -- --check` is clean (the docs test runs the same check).
3. The [device matrix](devices.md) passes locally on a Mac: Android modern and low-memory, iPhone, iPad, the Mac app, and the web e2e.
4. History scan: no emails, phone numbers, keys or tokens in the commits to be published.
5. Screenshot diffs are reviewed; new baselines are committed on purpose.

## Steps

1. Raise `version` in `package.json` and `app.json`, plus `ios.buildNumber` and `android.versionCode`.
2. Run the gate above.
3. Merge to the code branch (`master` locally, `main` publicly: see the mirror below).
4. Push a tag `vX.Y.Z` matching `app.json`'s version. `release.yml` then:
   - checks that the tag equals `app.json`'s version, runs `brand:check`, typecheck and tests;
   - runs the Devices workflow in fast mode (web and Windows browsers);
   - after those pass, deploys the web app to GitHub Pages (with the signed catalog from the `apps` branch);
   - builds the Android APK and AAB (signed with the upload key when its secrets are set, else a debug key) and the Mac DMG (ad-hoc signed unless a Developer ID is set), and attaches them to a GitHub release.
5. Check the live site, install the APK, open the DMG.
6. iOS is built on a Mac with `scripts/release-ios.sh` ([store checklist](../STORE-CHECKLIST.md)); nothing uploads to a store automatically. There is no EAS.

## Signing inputs

All empty by default; unset, each script still builds (debug-signed, unsigned or ad-hoc) so you can check it.

| Script | Output | Signs when you set |
| --- | --- | --- |
| `scripts/release-android.sh` | `dist-native/android/Utopia.aab`, `.apk` | `ANDROID_KEYSTORE`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` |
| `scripts/release-ios.sh` | `dist-native/ios/Utopia.xcarchive`, `.ipa` | `APPLE_TEAM_ID`; `IOS_EXPORT` (`app-store-connect`, `release-testing`, `debugging`) |
| `scripts/mac.sh` | `dist-mac/Utopia.dmg` | `MAC_SIGN_IDENTITY`; with `MAC_NOTARY_PROFILE` also notarised and stapled |

In CI the Android keystore comes from the `ANDROID_KEYSTORE_BASE64` secret and its three companions.

## When a tagged release fails in CI

Do not force-move the tag and do not burn a version number. Push the fix to `main`, then dispatch the workflow for the same tag: `gh workflow run release.yml --ref main -f tag=vX.Y.Z`. The Android build on a hosted Linux runner needs swap, a 2 GB Kotlin daemon and a single architecture (arm64) or the Skia C++ build is killed; the workflow already does this.

## Mirror to public main

Day-to-day work happens on a local branch with full history. The public repository carries a snapshot on `main` and the signed catalog on `apps`. To publish a snapshot without the private history:

1. Make a commit whose tree is the code branch's tree and whose parent is the public `main`: `git commit-tree <branch>^{tree} -p origin/main -F message.txt`.
2. Push that commit to `main` only after the history scan above. Quote the refspec in zsh.
3. A snapshot push does not release anything. The web app and the artifacts update only through a `vX.Y.Z` tag and `release.yml`.

The apps catalog is published separately by `scripts/publish.mts` from a machine holding the signing key: [ADR 0016](../decisions/0016-apps-on-their-own-branch.md). Never make a private apps repository public without a deliberate decision.

## After the release

Update the README's roadmap if something shipped, add a decision record for anything non-obvious, and check the nightly [Devices](ci.md#devices) run.
