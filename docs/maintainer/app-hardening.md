# App hardening

Back to the [maintainer guide](index.md). What makes the shipped APK, AAB, Mac app, iOS app and web build harder to take apart or tamper with, what a test or workflow checks, and what is left to the owner.

## What cannot be prevented

- Any app on a device can be inspected: its files, its network traffic, its memory on a rooted or jailbroken device. Obfuscation slows a reader; it does not stop one.
- Utopia's source is public. Nothing in the app is secret, and **security must never depend on secrecy of the app**: keys come from the user's device (Keystore, Keychain) or their own sync code, signatures are checked against pinned public keys ([sign.ts](../../packages/sync/sign.ts)), and the relay only ever sees ciphertext ([threat model](../THREAT-MODEL.md)).
- Re-signing an APK or repackaging a web build gives an attacker a *different* app, not access to your data: your data lives under your device's app sandbox and your keys.

So the aim is to raise the cost of casual tampering and to make a tampered release *noticeable*: signatures and attestations on what we publish ([release process](release.md#verify-a-release)).

## What is on, and what checks it

| Platform | Setting | Where | Checked by |
| --- | --- | --- | --- |
| Android | R8 minify and resource shrinking on release builds; full mode is AGP's default | `app.json` › `expo-build-properties` | `test/repo-health.test.ts` |
| Android | Cleartext HTTP off; user-installed CAs are not trusted (the platform default for apps targeting API 24+, so the system CA set is what applies) | same | same |
| Android | Release APKs are not `debuggable`; Hermes ships bytecode, no JS source map | Gradle release type; `expo export`/Gradle write none | `scripts/scan-release.sh` (aapt2 `application-debuggable`, `.map`, `sourceMappingURL`) in `release.yml` |
| Android | v2/v3 signing, upload key from the `release` environment | `scripts/release-android.sh` | release workflow |
| macOS | Hardened runtime, notarisation-ready entitlements without `get-task-allow`, `disable-library-validation`, JIT or unsigned-memory exceptions; local symbols stripped | `scripts/mac.sh`, `desktop/mac/Utopia.entitlements` | `test/repo-health.test.ts`; the DMG is mounted and scanned in the `mac` job |
| iOS | Release configuration archive, no debugging entitlement in the export (`method` is `app-store-connect`, `release-testing` or `debugging` only on request) | `scripts/release-ios.sh` | owner, before upload |
| Web | No source maps in `dist`; no private keys; the parity debug screen cannot leak in | `ci.yml`, `pages.yml` | `scripts/scan-release.sh dist`, the parity-leak grep |
| All | Checksums signed (cosign, keyless), SLSA provenance on every file, SBOM | `release.yml` | [verify steps](release.md#verify-a-release) |

`scripts/scan-release.sh` fails a job on source maps, a trailing `sourceMappingURL`, keystore/`.p12`/`.env`/`.utopia-key` files, a PEM private key, or a debuggable APK. Its behaviour is tested in `test/repo-health.test.ts`.

## Left to the owner (needs a decision, an account or a device)

1. **Notarisation:** everything is ready (`MAC_SIGN_IDENTITY`, `MAC_NOTARY_PROFILE` in `scripts/mac.sh`); it needs your Apple Developer account.
2. **Check the signing certificate at start-up and refuse to load secrets on a mismatch (Android).** Not built: it needs native code and a decision. Play App Signing re-signs the AAB with Google's key, so a "same certificate as the upload key" rule would lock real Play users out; the check would have to accept both the upload/sideload certificate and Google's app-signing certificate, which you must read from the Play console. An attacker who re-signs also controls the code that would do the check, so it only catches careless repackaging. Decide whether that is worth a native module.
3. **Root, jailbreak and tamper detection:** the maintained options that work without a server are weak and bypassable; the strong ones (Play Integrity, App Attest) need Google's or Apple's server and a backend of ours, which [ADR 0003](../decisions/0003-local-first-no-server.md) rules out. Recommendation: do not add it.
4. **Web CSP and Subresource Integrity:** GitHub Pages cannot set headers, so a CSP would be a `<meta>` tag, and Expo's web export emits inline scripts, WebAssembly (Skia, SQLite, Argon2) and module loads that a strict policy blocks. It needs a browser test pass with the policy in report-only mode first, and SRI needs the export to hash its own bundles. Both change what the web app is allowed to do, so they are held for your go-ahead rather than shipped untested.
5. **Android backup rules:** `expo-secure-store` is configured with `configureAndroidBackup: false`; the Expo default (true) excludes its preferences from Google backup, which is the safer setting because Keystore keys do not survive a restore anyway. Say if you want it switched; `android:allowBackup` is deliberately left on so a restored phone keeps its app data.
6. **First run of R8:** minification can drop reflection-used classes. The device matrix's Android emulator runs on CI for every push to main (a debug-flag Release build, with R8 on) are the check; if it fails, add keep rules via `expo-build-properties`' `extraProguardRules`, not by turning minify off.
