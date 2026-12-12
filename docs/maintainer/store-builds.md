# Store-ready builds

Back to the [maintainer guide](index.md). Moved from the README; the release steps are in [Release process](release.md).


Release builds are made on your own machine: no EAS, and nothing here uploads to a store. Every signing value is empty by default; unset, the iOS and Mac scripts still build (unsigned or ad-hoc) so you can check them, while the Android script stops: a release is never signed with the public debug key. The owner's steps, privacy answers and store listing are in [docs/STORE-CHECKLIST.md](../STORE-CHECKLIST.md).

| Script | Output | Signs when you set |
| --- | --- | --- |
| `scripts/release-android.sh` | `dist-native/android/Utopia.aab` + `.apk` | `ANDROID_KEYSTORE` (path to your upload keystore, outside the repo), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` (defaults to the keystore's) |
| `scripts/release-ios.sh` | `dist-native/ios/Utopia.xcarchive` + `Utopia.ipa` | `APPLE_TEAM_ID` (a paid Developer Program team Xcode is signed in to); `IOS_EXPORT` = `app-store-connect` (default), `release-testing` or `debugging` |
| `scripts/mac.sh` | `dist-mac/Utopia.dmg` | `MAC_SIGN_IDENTITY` ("Developer ID Application: … (TEAMID)", hardened runtime, `desktop/mac/Utopia.entitlements`); with `MAC_NOTARY_PROFILE` (from `xcrun notarytool store-credentials`) also notarised and stapled |

Exactly what the owner must supply: a Google Play developer account and an upload keystore with its alias and passwords; an Apple Developer Program team id with Xcode signed in to it; a Developer ID Application certificate and a notarytool keychain profile; a privacy policy URL; and the choice of bundle ids (`dev.utopia.app`, `dev.utopia.mac`) before the first upload. Raise `ios.buildNumber` and `android.versionCode` in `app.json` before each upload.
