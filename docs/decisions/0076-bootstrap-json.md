# ADR 0076: All UI is JSON; every device boots a frozen bootstrap JSON

- Status: Accepted (owner, 2026-12-15: "ANYTHING UI should be JSON, and by default we run a JSON that is frozen - like a bootstrap json for everydevice")
- Date: 2026-12-15

## Context

54 system screens are already JSON apps (apps/system). 14 shell .tsx files (651 lines: launcher folders, tabs, nav slot, quick settings, modes, the system index) still draw UI in code.

## Decision

1. **Every screen is JSON**, the shell included: launcher, navigation, tabs, folders, quick settings, Settings, onboarding, lock, errors. Code under src/shell keeps only handlers behind JSON actions; no .tsx draws UI outside the renderer (core).
2. **Bootstrap JSON per device class** — phone, tablet, desktop, watch, TV (Android TV), car — shipped inside the build in `bootstrap/<device>.utopia.json`, signed with the release key and versioned with the app.file contract. At start the renderer loads it; it is the frozen default every device runs.
3. **Frozen**: a bootstrap file changes only with a release and a commit citing an Accepted ADR (core-guard covers `bootstrap/`). People change their own experience by layering on top (their settings, installed apps, a workspace, a family), never by editing the bootstrap.
4. **Fallback**: if a layer is broken the device still boots the bootstrap; a broken bootstrap fails the release gate, never a device.
5. Watch and TV boot their own bootstrap on their own runtime (ADR 0074).

## Why

One renderer, one format: the thin-shell promise. A frozen known-good boot means no update or bad app can leave a device unusable.

## Alternatives considered

- Keep shell chrome in code: two UI systems, and shell edits stay risky.
- Unfrozen bootstrap: a bad edit can brick every device's start.

## Consequences

- Lane S1: move the 651 lines of shell .tsx UI into JSON screens + catalog components (renderer additions go through an R lane), write the 6 bootstrap files, boot from them.
- ADR 0075 freeze scope: spec, contracts, runtime, sync, shell handlers, bootstrap/. device/native stay guarded and grow by native-op plugins.
