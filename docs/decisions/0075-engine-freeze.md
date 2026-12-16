# ADR 0075: Freeze the engine at the end of 2.7

- Status: Accepted (owner, 2026-12-15: "by end of this release can we freeze that as well?")
- Date: 2026-12-15

## Context

ADR 0059 froze the core (renderer, A2UI, app frame, brand, profile, app.config.ts, native registry). The code every app leans on — shell, runtime, sync, spec, device, native, contracts — is still open, and 2.7 lanes change it daily. One bad change there breaks every app.

## Decision

1. When v2.7.0 is tagged, `scripts/core-guard.mts` `CORE` grows to include `src/shell/` (handlers only, once ADR 0076 moves all shell UI to JSON), `packages/runtime/`, `packages/sync/`, `packages/spec/`, `contracts/` and `bootstrap/`. `packages/device/` and `packages/native/` stay open but checked before merge; new hardware arrives as native-op plugins (owner, 2026-12-15: they change too often to freeze).
2. From then on a change there needs a commit citing an Accepted ADR, as for core today; lanes that need it are R-style lanes named in that ADR.
3. Until the tag, those paths stay open so 2.7 lanes (W1, the showcase apps, native lanes) can land; risky merges are checked before merging (lane.sh).
4. New features after 2.7 go in apps, tools, plugins and packages outside the frozen set, through capabilities and extension points.

## Why

The platform promise needs a stable engine; apps and plugins move fast on top of it.

## Alternatives considered

- Freeze now: blocks W1 wiring and the native lanes mid-release.
- Never freeze: every release risks every app.

## Consequences

- F2 (release step) adds the paths to `CORE` in the same commit as the tag prep.
- The guard's error tells the author which ADR-backed lane may change the path.

## Amendment (owner, 2026-12-15)

2.7 is the last release where core and frozen parts may change freely, and it is held to the strictest bar: everything app-shaped leaves core now (ADR 0079), so the freeze starts clean. From v2.7.0 on, touching frozen parts (spec, contracts, runtime, sync, shell handlers, bootstrap, renderer) is discouraged and needs a stated necessity — a bug, security, or a new device/hardware primitive — plus an ADR. New features go in JSON, levels and packages, never core.
