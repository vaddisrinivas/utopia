# Device matrix

Back to the [maintainer guide](index.md). Design: [parity across web, iOS and Android](../design/parity.md).

## What is checked

On every target: the parity replay (recordings of real app behaviour replayed on the hidden `/debug` screen in each recorded zone, so Hermes and Node agree), the shell screens shot in dark and light and compared with baselines, and Settings, Phone features with hardware faked (camera, location, battery, notification, fingerprint, motion, SMS).

| Target | Profile | How to run (on a Mac) |
| --- | --- | --- |
| Android, modern | API 35, Pixel 7 Pro class, 4 GB RAM, 512 MB heap | `scripts/devices/android.sh --profile modern --build` |
| Android, low memory | API 31, 2 GB RAM, 128 MB heap | `scripts/devices/android.sh --profile lowmem` |
| iPhone | iPhone 17 Pro Max simulator | `scripts/devices/ios.sh --device "iPhone 17 Pro Max" --build` |
| iPad | iPad Pro 13-inch (M5) simulator | `scripts/devices/ios.sh --device "iPad Pro 13-inch (M5)"` |
| Mac app | built DMG on a virtual display | `sh scripts/vmac.sh start`, then the Mac check (`scripts/devices/mac.mts`) |
| Web | Chromium, a debug build, a relay | `npm run e2e` (see [testing](../contributor/testing.md)) |
| Windows | browsers in CI | `devices.yml` |

Other devices the product is meant for: a Samsung phone, an iPad, a Windows machine, an older low-memory Android and a small Android. The apps say what will not work on a device ([what works where](../guide/devices.md)).

## Rules

- Checks stay off your own screen: emulators run headless and the Mac app runs on a virtual display. Do not drive a real phone unless the owner is not using it, and never send calls or texts.
- A screenshot diff is reviewed by image diff, not by eye; look at changed baselines before committing them.
- New baselines go to `review/screens/new/<platform>`; copy to `test/baselines/<platform>` deliberately.
- `scripts/devices/phone.sh` targets a physical phone by serial and touches nothing else.
- The matrix is the gate in [Release process](release.md); the same jobs run nightly on hosted runners without blocking ([CI](ci.md#devices)).

## When one fails

Read the first causal error in the job log, not the last. If the same failure repeats twice, change the diagnostic (smaller flow, one `--only` feature) instead of rerunning. A flaky emulator is not a reason to skip the gate: rerun the profile, and file what you saw.
