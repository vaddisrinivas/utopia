# ADR 0099: Device features: port lane/n1-device-features onto the package layout

- Status: Proposed (owner: say OK to DEV1 to accept)
- Date: 2026-12-20

## Context

`lane/n1-device-features` (38 commits, 205 files: 117 modified, 88 added) adds 12 native ops (alarm, contactsBulk, dataPacks, docView, graphLayout, healthWrite, liveActivity, maps, nfcWrite, track, transcribe, vcard, vision), the `modules/utopia-device` Expo module (Kotlin and Swift), watch and TV targets and 12 small apps. It was cut from `f94f2a4f3`, before [ADR 0097](0097-workspace-packages.md) and [0098](0098-core-into-packages.md) moved `src/*` into `packages/*`. A trial `git merge-tree` against current integrate shows 69 conflicts: `packages/core` 10, `catalog/families` 8, `src/utopia` 6, `src/renderer` 5, `docs/reference` 5 (generated), `test/golden` 4 (generated), `packages/spec` 3, `docs/decisions` 2, plus 4 new tests.

## Decision

1. Do not merge the branch. Cut `lane/DEV1` from integrate and port it in four steps, each its own commit: (a) additive files that cannot conflict (`modules/utopia-device`, `targets/*`, `assets/tv`, `packages/native/*` new ops, the 12 apps); (b) `src/utopia/*` files to their `packages/*` homes through the package aliases; (c) the small edits to `packages/core`, `packages/spec`, `catalog/families` under the open DEV1 core-allow entry; (d) regenerate every generated file and golden, never hand-merge them.
2. Ops register through `packages/native/registry.ts` like the existing ops; no new registry, no change to `contracts/schemas.ts` except by regeneration. A contract hash change stops the port and goes to the owner.
3. Native code (Kotlin, Swift) is copied as is; it is built only by the device matrix (2.8.6), not by this lane.
4. wallet-pass stays missing (needs the owner's Apple certificate).

## Consequences

- The port is a reviewable diff of about the size of the branch, not a conflict merge. Cost: a worker of Sonnet size for one lane (L).
- Core touch is limited to what the open DEV1 entry allows; anything refused is listed for the owner.
- The old branch stays until the port merges (keep, per owner checklist 7.4).
