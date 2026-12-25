# ADR 0015: One release, after every device check passes

- Status: Accepted
- Date: 2026-12-07 (from the commit history)

## Context

Utopia targets web, iOS, Android and the Mac. Hosted emulators were slow and flaky, and macOS runners are scarce. Releasing per change would ship unchecked platforms.

## Decision

Work stays on local `master` until a wave is done. Before tagging, the device checks run locally on a Mac (Android modern and low-memory emulators, an iPhone and an iPad simulator, the Mac app on a virtual display). Then a `v*` tag triggers `release.yml`, which checks again, runs web and Windows browser checks, and publishes the web app, APK, AAB and DMG. Emulators also run nightly on GitHub, not blocking. No EAS: builds are local or in Actions. Details: [release process](../maintainer/release.md).

**Amended 2026-12-12:** the device matrix (emulators, simulators, the Mac app, Windows browsers) now runs on CI for every push to main, in parallel, and the release no longer repeats any test: `release.yml` accepts a tag only for a commit whose CI run passed, then builds, smoke-tests each artifact, scans, signs, attests and publishes. The principle stands (one release, after every platform passed); the checks moved from a laptop and the release run to CI.

## Why

- One tested release beats per-wave pushes.
- Device checks that need a Mac and hardware are cheaper locally than on hosted runners.

## Alternatives considered

- **Release on every merge**: cheap to do, risky for platforms nobody checked.
- **A self-hosted runner or Docker device farm**: rejected as more to keep running.

## Consequences

- A failed tagged release is fixed by pushing the fix to `main` and dispatching `release.yml` for the tag; the tag is not moved. Amended 2.8.8: the workflow builds the tag's own commit, so this covers faults in the workflow or passing ones; a fault in the code takes a new version number.
- Releases are infrequent and big.

[All decisions](index.md)
