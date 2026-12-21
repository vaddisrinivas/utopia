# ADR 0096: The renderer reaches the shell only through one host port

- Status: Accepted
- Date: 2026-12-19

## Context

Core (ADR 0090) should change about once in two years, but `src/renderer` imports outer layers: 51 lines into `src/shell` (40 strings, 11 undo/sys/introState/demoTrack/car/bootstrap) and 20 `Platform.OS` uses (`test/core-fitness.json` ceilings 51 and 23, "target 0 via injected host services"). Every shell change can therefore ripple into core, its gate and its owner entries. Measured in `docs/roadmap/reports/SCOPE1.md`, checked in `SPLIT-VALIDATE3.md`; plan `docs/roadmap/SPLIT-PLAN.md` v3.1, accepted by the owner 2026-12-19.

## Decision

1. `src/renderer/host.ts` declares one interface `Host` (about 16-22 members: strings `t`/locale and the 11 shell services) plus `setHost(h)`; module-level, because catalogs are built at import time.
2. `src/app/_layout.tsx` (the composition root, intentionally outside the purity rule) installs the real host before the renderer renders; `test/setup/app.ts` installs it for tests; the default host throws so a missing install fails loudly.
3. `Platform.OS` in the renderer goes through the existing `packages/util/platform.ts`, no host member.
4. Lane X2 lowers `shellImportsRenderer` and `platformOS` ceilings in `test/core-fitness.json` as each sub-step lands; a partial landing is allowed (the ratchet keeps it from regressing).
5. A layer manifest (`scripts/layers.json`, lane X1) records every tracked path's layer and allowed edges, ratcheted the same way.

## Why

Dependency inversion: core owns the interface, outer layers own the implementation. Core stops changing when the shell changes, and the remaining renderer edges become a number that can only fall.

## Alternatives considered

1. Absorb runtime, spec and device into core: no port, but core grows ~+10.5k lines of code that changes monthly; rejected.
2. Move `src/shell/strings` into core: 4.1k lines with module state and expo-localization, read by ~20 scripts by path; rejected.
3. React context instead of `setHost`: catalogs are built at import time, before any provider; rejected.

## Consequences

- One new core file (~40 lines) and net-neutral import swaps; X2's core-allow entry caps net lines at 60.
- Every new renderer need for shell behaviour adds a `Host` member; the member count is kept small by review.
- `capabilities.gen.ts` leaving the renderer is a later lane with its own entry.
- Backward compatibility: no app, spec or stored format changes.

## Landed (lane X2, partial)

`src/renderer/host.ts` (port) and `src/shell/host.ts` (implementation, imported first in `_layout.tsx` and `test/setup/app.ts`). Host members: the 7 string functions. Renderer imports of `src/shell`: 51 to 13 (the 40 string lines are gone). Left for a follow-up: `bootstrap`, `car`, `undo`, `demoTrack`, `introState`, `sys/*` and the `Host` type edge: those modules load expo and mocks per test file, so a test setup cannot install them early without breaking file-level mocks; `shellFrames` and `sysApp` are shell screens and belong in the shell. `Platform.OS` unchanged. Ceiling now 13.