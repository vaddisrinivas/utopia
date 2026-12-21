# ADR 0098: Core becomes two packages, @utopia/a2ui and @utopia/core

- Status: Accepted (2026-12-20)
- Accepted by: owner
- Date: 2026-12-20
- Amends: [0059](0059-core-freeze.md) and [0090](0090-core-ratchet.md) (core paths change; the rules do not). Executes decision 3 and 8 of [0097](0097-workspace-packages.md). Builds on [0096](0096-renderer-host-port.md).

## Context

ADR 0097 made every `packages/<name>` a workspace package and broke the package import cycle (16 packages to 0). Core is still a path list: `src/a2ui` (protocol, about 850 lines) and `src/renderer` with its host port (about 6,400 lines) plus `src/brand*.ts`, `src/profile.ts`, `src/app`. ADR 0096 removed the renderer's edges into `src/shell`, so the renderer can leave `src/` without dragging shell code with it. Measured on master: renderer and a2ui are imported by `src/shell`, `src/app` and tests only through relative paths, and by ten packages through one-line stubs left for this move.

## Decision

1. `src/a2ui` moves to `packages/a2ui` (`@utopia/a2ui`), `src/renderer` (including `host.ts`) moves to `packages/core` (`@utopia/core`). Pure move plus import-specifier rewrite: no behaviour change, net lines 0, every moved file a rename at 99% or more (`git diff -M`).
2. `src/app/_layout.tsx` stays: it is the composition root and imports `@utopia/core`. `src/brand.ts`, `src/brandErrors.ts`, `src/profile.ts`, `app.config.ts`, `bootstrap/` do not move in this ADR.
3. `scripts/core-guard.mts` CORE gains `packages/a2ui/` and `packages/core/`; `src/renderer/` and `src/a2ui/` stay in CORE for one release as tombstones so a lane resurrecting an old path is flagged.
4. The 7 one-line stubs left by the package rewrite are deleted in the same lane, after the core importers are repointed (core-allow entry PKGCORE1).
5. Coverage globs and floors in `vitest.config.mts` (`src/renderer/**` 85/71, `src/a2ui/**` 96/85) are re-pointed to the new paths and never lowered. `knip.ts`, `scripts/size-budget.json`, the Metro stub for `webview.web.tsx` and doc references follow.
6. `budget.core` is added to `core-allow.yaml` (owner commit) at the measured total on merge day; `budget.src` drops by the moved lines through the existing ratchet.

## Why

A package boundary is what makes "core changes about once in two years" enforceable: one import surface, one version, one place the guard looks. It cannot be expressed from outside core, and the move is mechanical now that the renderer host port and the package cycle fix have landed.

## Alternatives considered

- Leave core under `src/` (status quo): works, but core stays reachable by any relative import and cannot be versioned on its own. Kept as the fallback if the Metro bundle check fails.
- One package `@utopia/core` for both: a2ui is a leaf imported by many packages, the renderer is not. Two packages keep a2ui cycle-free. Folding them later is a small change.
- Move brand/profile too: they are not part of any import cycle; leave for a later ADR.

## Consequences

- Backward compatibility: app files, the app spec and every stored or exchanged format are unchanged. Import paths change inside the repo only; old `src/renderer/*` and `src/a2ui/*` paths are dropped, not shimmed.
- Every renderer test and about 150 shell files change import specifiers. The Metro and vitest `@utopia/*` globs already cover the new packages; the web bundle and one native bundle must be rebuilt and compared before the move merges.
- Rollback: revert the move commit and the owner commit that edits `core-allow.yaml` and CORE; tombstone paths make the reverse mapping trivial.

[All decisions](index.md)
