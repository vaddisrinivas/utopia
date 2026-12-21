# Parity across web, iOS and Android (design note, E7)

Status: approved by the owner on 2026-12-07 (answers at the end). Steps 1, 2 (web) and 4 are built (E7, see "What is built"); devices are E12.

## Goal

1. The same app and the same action sequence give the same data on web, iOS and Android.
2. One screenshot per component per platform, for a person to review.

Point 1 can be checked by a machine. Point 2 can only be looked at; a machine can at most flag big changes.

## What already gives parity for free

- **One runtime.** `packages/runtime/runtime.ts` (`AppRuntime`) is plain TypeScript. Every platform runs the same ops, paths and computed values. Anything that touches the device is a `native` op behind `host.native`.
- **jsdom gate.** `test/apps.test.tsx` renders every file in `apps/` (1,023 today), presses every button and fails on any runtime error. It proves the apps work on one engine (Node's V8) with a fake device (`test/fakeDevice.ts`).
- **Web through Playwright.** `os-check`, `device-check`, `shell-check` and `tabs-check` drive the real web build in Chromium; CI already installs Chromium and runs them (`.github/workflows/ci.yml`, 15-minute limit, Linux).
- The renderer is one set of React Native components; web uses react-native-web. The jsdom gate therefore says little about native layout.

## Where platforms can really differ

| Area | Why it can differ |
| --- | --- |
| `native` ops (notifications, health, NFC, camera, files) | Different modules per platform; web has fallbacks or none. Permissions differ (`app.json` lists Android ones only). |
| Storage | Phones: expo-sqlite's localStorage. Web: IndexedDB behind an in-memory copy, plus real localStorage for small keys (`packages/sync/storage.ts`). Same interface, different limits, ordering and failure modes. |
| JS engine | Phones run Hermes; web and Node run V8. Likely gaps: `Intl` (number, date and plural formats), `toLocaleString`, time zones and DST, regex features (lookbehind, named groups, unicode property escapes), `localeCompare` sorting, float formatting. These hit the date helpers, `functions.ts` and any format op. |
| Layout and text | Font metrics, safe areas, keyboard, scroll. Only screenshots show this. |
| Time and locale | Each device or simulator has its own time zone and locale. |

The first four rows (data) are the dangerous ones: they silently change what a user sees or saves. Layout differences are visible and cheaper to review by eye.

## Harness options

Costs are my estimates except CI prices (cited). GitHub-hosted rates for private repos: Linux 2-core about $0.006/min, macOS about $0.062/min (roughly ten times Linux); public repos on standard runners are free ([RunsOn](https://runs-on.com/github-actions/pricing/), [DEV summary](https://dev.to/devopswithumar/github-actions-pricing-in-2026-what-changed-and-how-to-pay-less-25i3); secondary sources, check GitHub's own pricing page). Whether the repo is public decides most of the money below.

**A. Data-parity runner (replay recordings).**
A recording is a JSON file: app id, start data, list of actions, expected data after each step. The runner builds an `AppRuntime`, replays the actions, and emits the data (stable-stringified, hashed). Expected files come from the Node run (V8); a platform differs if its output differs.
- A0, Node/V8: a vitest file, about 1 day, free, runs in `npm test`. Catches runtime logic drift, not engine drift. A needed baseline.
- A1, Hermes CLI: `hermes-engine-cli` ships `hermes`, `hermesc` and `hbcdump`, but is deprecated, version 0.12.0, last published about four years ago ([npm](https://www.npmjs.com/package/hermes-engine-cli)). Hermes must match the React Native version ([Hermes repo](https://github.com/facebook/Hermes)), so an old CLI would not behave like RN 0.88's Hermes. Building current Hermes from source (CMake/Ninja) works but is slow to set up and keep. Not recommended.
- A2, debug route in the app: a hidden screen (dev builds only) that replays the bundled recordings through `AppRuntime` on the real Hermes in the real app, shows the hash list and optionally POSTs it to the relay (`scripts/relay.mts` exists). The same code runs on web too. About 2 to 3 days. Needs a simulator and an emulator, but only to boot the app and open one URL, with no UI scripting.

**B. Maestro flows on simulators and emulators.**
YAML flows that open the app, open the debug route (or tap through an app) and take screenshots. Android runs on `ubuntu-latest` with KVM and `reactivecircus/android-emulator-runner`; iOS simulators need a macOS runner ([DEV guide](https://dev.to/mayvinrmm/how-to-run-maestro-tests-on-android-and-ios-in-github-actions-jd4), [Marketplace action](https://github.com/marketplace/actions/maestro-test-action)). Sources disagree on KVM for hosted Linux; verify on a first run. Open-source Maestro drives iOS simulators only, not real iPhones; its cloud is paid.
- Build: about 2 days for the first platform, 1 more for the second.
- Native builds are the slow part: prebuild plus Gradle about 10 to 20 minutes on Linux, Xcode about 15 to 25 on macOS (guesses; measure). One 30-minute iOS run is about $1.90 on a private repo, free on a public one. A 20-minute Android run is about $0.12. Run nightly or on a label, not every push.
- Detox is the alternative (JS-driven, faster, more setup); Maestro's YAML is simpler for screenshots.

**C. EAS builds.**
Compile on Expo's servers instead of CI (`ios/` and `android/` are absent; prebuild generates them). It removes compile minutes, not the macOS run minutes. Free-tier limits and prices not verified. Skip at first.

**D. Playwright screenshots for web.**
Already available. One page per component (a gallery route, or each catalog component with fixture data), fixed viewport and colour scheme, saved to `review/` (CI already uploads that folder on failure). About 1 day, free, a few Linux minutes.

## Recommendation: the cheapest harness that catches real differences

Steps; each is useful alone, and the spend stops if one finds nothing.

1. **Recordings and Node baseline** (A0). About 20 apps that use dates, money, sorting and text formatting; replay in vitest, under three time zones (overlaps E9). Free.
2. **Debug route** (A2). Same recordings inside the real app: first on web (Playwright, free), then on an Android emulator by hand, comparing hashes. This is where a Hermes vs V8 gap first shows, at almost no CI cost.
3. **Android in CI** (B, Linux, about $0.10 a run): boot the emulator, open the debug route, assert hashes equal the baseline. Nightly.
4. **Web screenshots** (D), one per component, reviewed by eye on release.
5. **iOS in CI** (B, macOS, about $2 a run if private): only if steps 2 and 3 found real differences. Until then run the debug route on a local simulator by hand.

Stays manual: `native` ops that need hardware or prompts (camera, NFC, health, notifications, permission dialogs); judging layout and screenshots; full-disk and quota behaviour on real devices; iOS in CI until step 5.

Rough total: 4 to 6 days of work, near $0 for steps 1 to 4, about $2 per iOS run later.

## What is built (E7)

- **Step 1.** `test/parity/recordings.json`: 21 catalog apps (dates, money, sorting, text formatting), each an action sequence plus the expected hash per time zone. `test/parity/replay.ts` replays one on a fresh `AppRuntime` with a fixed clock, seeded ids and the fake device, and hashes the saved data, screen, toasts and native calls (sorted keys, SHA-256). `test/parity.test.ts` runs them in New York, Kolkata and Auckland. An app changed on purpose: `PARITY_UPDATE=1 npx vitest run test/parity.test.ts`.
- **Step 2.** `src/app/debug.tsx` runs the same replayer in the app and shows each hash against Node's. It exists only in builds made with `EXPO_PUBLIC_UTOPIA_DEBUG=1`; elsewhere the flag folds the code away and `/debug` goes home. `test/e2e/parity.spec.ts` opens it in Chromium in each zone, and checks that the Pages build has no such screen.
- **Step 4.** `test/e2e/screens.spec.ts` shoots the shell screens and Showcase at 390 and 1440 px, dark and light, and compares them with `test/baselines/<os>/` through `scripts/pixeldiff.mts` (per-pixel threshold plus a changed-pixel ratio). `E2E_UPDATE=1` rewrites them. Baselines are per OS; CI (Linux) writes its own on the first run and uploads them as the `screens` artifact to commit.
- Both scripts run in `npm run e2e` and in CI; the debug build is served on port 8095 beside the Pages build on 8094.

## Devices (E12)

One command per platform. On phones and simulators the journeys are [Maestro](https://maestro.dev) flows (`scripts/devices/flows/*.yaml`: links, taps, waits, shots; iOS asks "Open in Utopia?" for a link from outside, so a flow taps Open); the shell scripts build, boot, fake the hardware with adb, the emulator console and simctl (in the background while a flow waits), and `scripts/devices/lib.mts --report` checks the hashes and shots the flows left. Each prints every check with ✓, ✗ or – (not checked, with why), then PASS or FAIL, and exits 1 on any failure. Each builds what it needs only when it is missing (or with `--build`): Release builds with `EXPO_PUBLIC_UTOPIA_DEBUG=1`, so the JS is bundled and runs on Hermes with no Metro. They never build in an `android/` or `ios/` they didn't make (the owner's release builds live there): run them in a fresh checkout or worktree, or pass `--apk` / `--app`.

| Command | Device | Parity | Screens | Faked hardware |
| --- | --- | --- | --- | --- |
| `scripts/devices/android.sh --profile modern` | AVD `utopia-modern`: API 36 (else 35), Pixel 7 Pro screen, 4 GB, 512 MB heap (S23 Ultra, M56) | all three zones (the emulator's zone is set per run) | 5 screens × dark/light | location (shell test providers for gps, network and fused: Play services never turn an `emu geo fix` into the balanced fix the app asks for), battery (`emu power`), notification (found in `dumpsys notification`), motion (`emu sensor set acceleration`), camera (the system camera app on the virtual scene), fingerprint (enrolled through Settings' own screens with `emu finger touch`, then matched), SMS delivery (`emu sms send`) |
| `scripts/devices/android.sh --profile lowmem` | AVD `utopia-lowmem`: API 31, 2 GB, 128 MB heap (Moto G60) | same | same | same |
| `scripts/devices/ios.sh --device "iPhone 17 Pro Max"` (or `"iPad Pro 13-inch (M5)"`) | its own simulator `utopia-<device>`, headless | all three zones (`SIMCTL_CHILD_TZ`) | same | location (`simctl location`), notification (allowed, shown on the home screen), a `simctl push` in Notification Center, Face ID (`notifyutil` enrol and match) |
| `npx tsx scripts/devices/mac.mts` (after `sh scripts/vmac.sh start`) | the Mac app around the debug web build (`review/mac-debug`, bundle id `dev.utopia.mac.parity`) | the Mac's zone (Node replays it if it isn't recorded) | 5 screens × 390/1440 × dark/light | none |
| `.github/workflows/devices.yml`, Windows job | Chromium and Edge on `windows-latest` | `npx playwright test --project=parity` (`PW_CHANNEL=msedge` for Edge) | `--project=screens` in Edge → `test/baselines/win32` | none |

- **Images.** Android picks the AVD image with Google Play services first (`google_apis_playstore`, then `google_apis`, then `default`): expo-location asks Play services for a fix, so on a plain `default` image the location check is skipped, not failed. This Mac has a Play image for API 36 only; `lowmem` runs on `android-31;default` until `system-images;android-31;google_apis;arm64-v8a` is installed. CI uses `google_apis` for both. Nothing is downloaded by the scripts.
- **Hashes.** `src/app/debug.tsx` logs one line, `parity-result {json}`, when every replay is done and keeps it on screen; a Release build drops `console.log`, so the phones read it off the screen (Maestro's `copyTextFrom`) and the Mac app off the page (every 2 s), and compare it with `test/parity/recordings.json` (or a Node replay in the device's zone, `scripts/devices/lib.mts --node-hashes`).
- **Screens.** Home, Create, Settings, Inbox and Showcase, opened by deep link (`utopia://…`), shot once the screen stops moving (Maestro's `waitForAnimationToEnd`), shrunk to 1x (small baselines, less sub-pixel noise) and compared with `test/baselines/<device>/` (`android-<profile>-<host>`, `ios-<device>`, `mac-app`). A missing set is written and copied to `review/devices/new/<device>` (the CI artifact to commit); `--update` rewrites. Fixed: status bar (Android demo mode, `simctl status_bar`), animations (Android), the clock (Android `cmd alarm set-time` before each mode, the Mac app an injected `Date`; both at the recordings' instant). Not fixed: the iOS simulator's clock, so Home and Showcase may change up to 2% there. A shot waits for the app to draw (a just-started app holds a steady blank frame). Discover is left out: on phones it lists the whole bundled catalog, which changes with every new app.
- **The Mac app.** `desktop/mac/main.swift` has an automation hook, on only when launched with `UTOPIA_AUTOMATION`: a throwaway web profile (your own Utopia data is never read or changed), no Dock icon and no focus taken, `UTOPIA_INJECT` run before each page, and stdin commands `open`, `size`, `js`, `shot`. `scripts/mac.sh` takes `WEB=`, `OUT=` and `ID=` to wrap the debug build under its own bundle id: WebKit keeps its WebCrypto key in the login keychain per bundle id, readable only by the build that made it, so a fresh ad-hoc build under `dev.utopia.mac` would meet a keychain prompt (and a page that waits). `mac.mts` drops the parity build's key after each rebuild. Its window goes behind everything on the virtual display `scripts/vmac.sh start` made (`--screen <id>` for another, `--main` for the main display): nothing shows on the screen someone is using, and WebKit doesn't slow a page that is on screen. Snapshots don't wait for a screen update (a still page may never get one), and the window is 1440×800 at its widest so it fits that 1440×900 display.
- **Found on the way.** A page opened within about a second of the web app's first start stays blank (seen in the Mac app: `open /debug` right after the first load); `mac.mts` waits for the first page to show. Worth a look in the app's start-up.
- **A connected phone.** `scripts/devices/phone.sh <serial>`: the same suite, only while Utopia is the app in front (checked before every check). It clears and changes nothing (Maestro adds its driver app for the run and the script removes it at the end), never calls, texts or emails, and never grants an app's consent. Parity needs a debug-flag build on the phone; screens are saved to `review/devices/phone-<model>` for a look, never compared or committed; hardware is location, battery and one test notification.
- **One device at a time.** Each emulator or simulator takes gigabytes: a script boots its own only when no other emulator (or simulator) is up (`--force` to override), and shuts down what it booted when it is done (`--keep` to leave it). Run the matrix one command after another.
- **CI.** `devices.yml` runs nightly (and by hand): Android `modern` (API 35) and `lowmem` (API 31) on Linux x86_64 emulators under KVM, iOS on `macos-26` (one build, iPhone then iPad), and Windows after a Linux job builds the web. Each uploads `review/devices` (or `review/screens`).
- **How long (this Mac, 2026-12-07, heavily loaded).** Builds: Android Release about 11 min from clean, iOS Release about 11 min from clean (85 s after a JS change), the Mac app 17 s (plus the debug web export, about 1 min). Runs: Android `modern` 7 to 8 min (boot 50 s, parity 40 s, screens 3 min, hardware 3 min), `lowmem` 6 min, the Mac app 1.5 min. An iOS simulator took 8 min to boot under that load.
- **Manual, because nothing fakes it:** NFC tags, real health data (Health Connect, HealthKit), the camera and motion on iOS simulators, SMS codes in an app (no op reads them until P14), sensors in the Mac app, the phone script (`phone.sh`, by its owner), and judging a screenshot diff.

## Owner's answers (2026-12-07)

1. ~~Is the GitHub repo public?~~ It is public, so GitHub's standard hosted runners, macOS included, cost nothing; step 5's cost is CI time, not money.
2. Steps 1 to 4: approved. iOS, Android, web and Mac must all pass before the final release; E12 runs the devices.
3. The hidden debug screen: approved (debug builds only, never Pages or store builds).
4. Apps and components: the default (about 20 apps with dates, money or sorting; the shell screens and the Showcase app for screenshots).
5. Screenshots are compared by a tool (image diff), not by eye.
6. Device checks are automatic wherever an emulator or simulator can fake the hardware (E12); only what none can fake (NFC, real health data) stays manual.
7. EAS is not used: builds are made locally on the Mac (Xcode, Gradle).

- Wide Home (1440): the three columns top-align themselves (`align: start` on each Column); a Row with `align: start` shrinks to content and clips the last column. The sidebar redraws after the starters load (packages/runtime/startersLoad.ts).
- APPFIX1: Home wide band is one column; folds listed in specs via replaces.
