# ADR 0074: Every device runs apps on its own

- Status: Accepted (owner, 2026-12-15: "all devices stay independent")
- Date: 2026-12-15

## Context

Watch and TV only showed screens and sent taps to a host (phone) that ran the app (ADR 0055 gave the watch its own network path, not its own logic). With no host online they were read-only. The owner rejected that.

## Decision

1. **Each device runs the app itself**: own runtime, own copy of the data, own sync. No device needs another to work.
2. **TV**: Android TV only (owner, 2026-12-15) — the full Utopia app with a 10-foot look and remote/focus navigation. No tvOS.
3. **Watch**: the same headless runtime (packages/runtime) on quickjs-ng (the ADR 0071 native module), plus a native renderer for the A2UI subset a wrist needs (SwiftUI on watchOS, Compose on Wear OS). JavaScriptCore is not on watchOS, so quickjs-ng is the one engine for both.
4. **Data**: each device keeps its own CRDT store and syncs over ADR 0069 directly (Wi-Fi/LTE through the relay), not through the phone. Pairing only shares keys.
5. **Apps declare** what runs on small devices (`targets`); the checker warns when a screen uses components the watch renderer lacks, and the watch shows a plain fallback, never a dead screen.

## Why

Independence is the platform promise: any device, on its own. One runtime bundle everywhere keeps behaviour identical.

## Alternatives considered

- Host-renders, device-shows (today): dead when the host is off.
- Separate hand-written watch apps: two codebases per app.

## Consequences

- New native lanes N-watch (quickjs-ng runtime + SwiftUI/Compose A2UI subset + own sync) and N-tv (Android TV build, focus navigation).
- Watch bundle size and battery budgets become release checks.
- Supersedes the "show and send" model of ADR 0055 for app logic; the mailbox stays as a transport.
