# ADR 0007: Mac app: a Swift WKWebView shell with one op registry

- Status: Accepted
- Date: 2026-12-06 (op registry 2026-12-11) (from the commit history)

## Context

A Mac app was needed. Two options were written up in [Mac app design](../design/mac.md): the iPad build running on Apple Silicon ("Designed for iPad"), or a wrapper around the web build.

## Decision

A small native Swift app (`desktop/mac/main.swift`) serves the web build in a WKWebView from inside the app, adds the menu bar and `utopia://` links, and reaches Mac hardware through one generic bridge: an op registry (`desktop/mac/ops/*.swift`, `bridge.swift`) with a bridge version, so adding a hardware feature never changes the shell. It is built by `scripts/mac.sh` into `dist-mac/Utopia.dmg`.

## Why

- No Apple Developer account, expiry or Xcode project to keep alive; it matches the self-built, offline stance.
- The layout and window already work.
- Every gap had a named task, while the iPad build's unknowns needed device checks that could not be done up front.

## Alternatives considered

- **iPad build on the Mac**: gives Keychain and biometrics for free, but needs a paid account, has no update channel and unknown limits.
- **Electron/Tauri**: a second large runtime for no gain over WKWebView.

## Consequences

- Mac-only native code (Swift) is not built by Linux CI; the Mac app is checked on a Mac before each release ([device matrix](../maintainer/devices.md)).
- The shell is immune to new device ops: they are added in the registry.

[All decisions](index.md)
