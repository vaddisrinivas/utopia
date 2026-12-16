# ADR 0080: The knip unexport of two core types (cc1121e3) was undone in 08071e74; no net change to core in v2.7.0

- Status: Accepted (owner, 2026-12-15: "Write an ADR")
- Date: 2026-12-15
- Deciders: owner

## Context

Commit `cc1121e3` ("knip: exit 0 ...") removed `export` from two types in core ([ADR 0059](0059-core-freeze.md)): `ClipFile` in `src/renderer/clipboard.ts` and `Block` in `src/renderer/frame.tsx`, so knip would stop reporting them as unused. It touched core without linking an Accepted ADR, so `scripts/core-guard.mts` flags it.

Commit `08071e74` restored both exports exactly ("core is frozen without an ADR; knip unused-type findings stay warnings"). Net effect: `git diff cc1121e3^..HEAD -- src/renderer/clipboard.ts src/renderer/frame.tsx` is empty (checked 2026-12-15), so v2.7.0 changes neither file.

## Decision

- `cc1121e3` is accepted as a no-op to core: the change and its revert cancel out.
- knip's unused-type findings in core are warnings and stay.
- Tooling (knip, lint, formatters) must not edit core files to satisfy itself; fix the tool config instead.

## Consequences

- The v2.7.0 release links this ADR for `cc1121e3`; the core guard passes for it.
- No core API change. `ClipFile` and `Block` stay exported.
