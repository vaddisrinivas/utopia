# ADR 0097: One repository, real workspace packages, core as an independently versioned package

- Status: Accepted (2026-12-20)
- Accepted by: owner
- Date: 2026-12-20
- Amends: [0008](0008-npm-workspaces.md) (workspaces beyond spec and tools), [0038](0038-monorepo-boundaries.md) (the "move to packages later" it deferred), [0059](0059-core-freeze.md) and [0090](0090-core-ratchet.md) (core paths change; the rules do not). Builds on [0096](0096-renderer-host-port.md). Not related to [0062](0062-workspaces.md) (user workspaces): this ADR says "workspace packages".

## Context

Core (ADR 0059/0090) should change about once in two years, yet its boundary is a path list plus a ratchet, not a package. Measured on master 8155d3e2b (rg/jq, read-only; sources in docs/roadmap/reports):

- Workspaces today: 2 of 28 `packages/*` dirs (`packages/spec` 2.13.0, `packages/tools` 1.6.1; both private, no `exports`). The other 26 (runtime, sync, device, blocks, native, ai, kit, ...) have no `package.json`.
- Nothing imports by package name: `rg 'from "@utopia/'` over src, packages, scripts, test = 0 files, not even for `@utopia/spec`. Imports are relative: 487 cross-package import lines inside `packages/` (excluding tools), 111 more reaching `src/`, deep paths such as `../../packages/spec/src/format`. No tsconfig `paths`, no project references; one root `tsc --noEmit` over `**/*.ts*`.
- Edges (X1 baseline, `lane/X1:scripts/layers.json`): core>platform 99, core>shell 51 (ADR 0096 removes), core>tooling 3, platform>core 71, platform>shell 25, platform>tooling 50, platform-inner>platform 75. Core imports platform and platform imports core, so package-level cycles probably exist (unverified until WS1 runs the graph).
- Core size ~8.3k non-test LOC (renderer 6469, a2ui 848, app 662, brand/profile 243); a2ui is imported by runtime 16, device 8, blocks 5, runner 5, sync 5, ai 4 files (SCOPE1).
- Tests: 571 files; platform is touched by 451 (79%), core by 92 (16%), core-only 17 (SPLIT-MEASURE). So a package-level selector gives little for platform changes; file-level `vitest related` (FASTPR1) is already the sharper tool.
- Cost: `check:pr` on a 1-file diff 64.6 s (typecheck 42.0, docs 13.0, contracts 6.3, size 3.3; FASTPR1, unmerged on lane/FASTPR1); full vitest 174-297 s; five gate reruns cost 2.8 hours of 2.8.0.
- Earlier plans: SPLIT-PLAN v3.1 (X1 layer manifest, X2 host port, X3 apps parity; "physical restructure = later lane X4, mechanical, only after 0 violations") and v2 (waves, ratchet). This ADR is that lane X4, made concrete as packages. ADR 0038 explicitly deferred it ("can come with the split").

## Decision

1. Every `packages/<name>` becomes an npm workspace package `@utopia/<name>` (private, `version` meaningful only where noted). Same single lockfile and `npm ci`; no pnpm, no Turborepo, no Nx.
2. Internal packages are source-only ("just-in-time"): `exports` points at `.ts` sources, no build step. Public surface = `exports` (an `index.ts` plus named subpaths); deep imports (`@utopia/runtime/internal/x`) are impossible by construction.
3. Core becomes `@utopia/a2ui` (protocol, leaf) and `@utopia/core` (renderer + host port from ADR 0096 + kit-registry glue). They release as one fixed group, semver-ed with changesets (`.changeset/`, MIT), so "core changes about once in two years" is visible as a version number. If the package graph shows `@utopia/a2ui` and the renderer can be one cycle-free package, fold them into one `@utopia/core` (WS2 decides from the measured graph).
4. Boundaries come from the package graph: each package's `package.json` `dependencies` must equal its actual imports (a ~80 LOC test, generalising X1's `scripts/layers.mts`), cross-package relative imports ratchet to 0, and layer rules (inner never imports outer) become rules over package names. `layers.json` is generated from the package graph and then deleted.
5. TypeScript project references and `tsc -b` (incremental, declaration-only) replace the single root `tsc --noEmit` once the graph is acyclic (WS5). The root project keeps `src/app`, `src/shell`, `test/`.
6. Affected checks are a ~60 LOC script over the workspace graph plus the existing `vitest related`: changed files -> owning packages -> dependents -> typecheck/lint those, run related tests. Wired into `check:pr` and CI `pr-fast`; the full suite stays in the release gate.
7. Apps stay data in the separate `utopia-apps` repo as the single source of truth; this repo keeps only a fixtures subset (`test/fixtures/apps`, driven by `test/apps-usage.json`) plus the bundled system/starter apps ADR 0076 needs offline. Decision 5 of SPLIT-PLAN v2 (what the binary ships) is a separate owner choice and not decided here.
8. Rollout is six lanes WS1..WS6 (WS-PLAN.md), each merging green alone; physical moves of core happen once, in WS4, behind an owner-only core-allow entry.

## Why

- Standard -> library -> code: npm workspaces + `exports` + TS project references are the platform standard; changesets is the maintained semver tool; the only new code is two small scripts. Hoisted npm `node_modules` is the layout React Native/Metro tooling expects; pnpm needs `node-linker=hoisted` for RN and a lockfile migration for no gain here.
- A package boundary is enforced by the resolver (`exports`), the compiler (references) and the manifest (deps), three independent checks, instead of one custom scanner.
- Core's "once in two years" becomes mechanical: the core package version, its changelog and the core-guard path list agree.

## Alternatives considered

- A. Workspace packages (chosen). Cost: ~600 import specifiers to rewrite (mechanical), cycle breaking, one core move.
- B. Manifest only (keep dirs, add `layers.json` ratchet; X1 as merged). Cheapest and already done; gives no resolver or compiler enforcement and no core version. Kept as the fallback if WS2's Metro pilot fails.
- C. Separate repos or submodules per package. Cross-cutting lanes (spec + runtime + renderer + apps) are daily work; submodule pins add a second release path (ADR 0038 rejected this; ADR 0097 does not change that). Revisit only for `@utopia/core` if a third party consumes it.
- D. Apps repo only (move apps out, leave code). Solves apps churn (936 of 1,300 files differ between repos, X3 parity; cause not diffed) but not code boundaries. Done as WS6, independent of A.
- Turborepo/Nx: MIT and maintained, but a task runner and cache for one developer on one machine; the affected script plus tsc `.tsbuildinfo` gets the same selection with no new dependency. Revisit if CI needs a remote cache.
- pnpm workspaces: stricter hoisting catches phantom deps, but RN/Expo want hoisting, and a lockfile migration touches every install path (mirror.sh, release.sh, CI).

## Consequences

- Backward compatibility: kept for app files, the app spec and every stored/exchanged format (nothing under `contracts/`, `bootstrap/`, the sync wire format or app JSON changes). `@utopia/spec` keeps its name and version 2.13.0; the published spec package, if any, is unchanged. Import paths change inside the repo only: relative -> `@utopia/<pkg>`; `packages/runtime/package.ts` still re-exports the spec (ADR 0008). Old paths for moved core files (`src/renderer/*`, `src/a2ui/*`) are dropped, not shimmed: ADR 0079-style leftovers are what 2.8 removed. A 5-line alias in vitest/tsconfig is not added.
- Mechanical churn: ~600 import lines across ~300 files, one codemod (extend `scripts/move-runtime.mts`, ADR 0059), commits split per package so each reverts alone.
- Tooling to update with the packages: `knip.ts` (per-workspace entries, or it reports every package as unused), `vitest.config.mts` coverage globs, `metro.config.js` (verify Expo SDK 58 auto monorepo mode; unverified, WS1 checks with one web export and one native bundle), `tsconfig.json`, size budgets (`scripts/size-budget.json`), `.gitignore`/`.git/info/exclude` overlays for `packages/tools`.
- Platform-extension files (`.web.ts`, `.ios.tsx`) must resolve through `exports` in Metro and vitest; this is the main technical risk and WS2 pilots it on `packages/native` before any bulk rewrite.
- New dev dependency: `@changesets/cli` (WS5); pinned exact, release-age rule applies.

## Interaction with ADR 0059 / 0075 / 0090 / 0096

- Core membership does not change; only paths do. Same commit as the move (WS4): `scripts/core-guard.mts` `CORE` gains `packages/a2ui/`, `packages/core/` (and `packages/core/**` entries for brand/profile if they move). `src/renderer/` and `src/a2ui/` stay in `CORE` for one release as tombstones, so a lane resurrecting an old path is flagged. A rename shows as delete + add; both sides are core, so net lines are 0, and `lane.sh` `maxNet: 0` is enough.
- `core-allow.yaml`: entries are globs by lane. WS4 needs one owner-committed entry (`lane: WS4`, paths `src/renderer/**`, `src/a2ui/**`, `packages/core/**`, `packages/a2ui/**`, `app.config.ts` if touched, `maxNet: 0`, reason `better-in-core`: single package boundary and version for core; whyNotOuter: a package boundary is what makes core's cadence enforceable and cannot be expressed from outside). Every other open entry that names `src/renderer/**` (13 open today: EXT1, MOT1, CORE3, WID1, NOTE2, FAM3, PERF3, LAYOUT1, LAYOUT2, ...) must be merged or closed before WS4, else its globs match nothing. The owner command rewrites survivors' globs in the same `Approved-by: owner` commit.
- The WS2 import codemod touches only non-core files; core files keep relative imports until WS4 rewrites them as part of the move, so WS1-WS3, WS5, WS6 need no core entries. Exception: any cycle break that needs a core edit gets its own entry named in the lane brief (net 0 or negative).
- ADR 0075 (frozen engine: spec, contracts, runtime, sync, shell handlers, bootstrap): unchanged; package manifests for those paths are additive files, but `packages/runtime/`, `packages/sync/`, `packages/spec/` are frozen paths, so adding `package.json`/`exports` there is a frozen-path edit: each needs the ADR link in the commit (this ADR, once Accepted). Say so in the lane brief.
- `budget.src` (17684 in core-allow.yaml) counts `src/`; moving ~7.3k LOC out lowers the total and the post-merge ratchet lowers the ceiling. Core would then be unbudgeted: add `budget.core` (owner-only edit) set to the measured total on merge day.
- ADR 0096: X2 must land (`renderer>shell` 51 -> 0, `platformOS` 23 -> 0) before WS4; a partial landing moves the remaining edges into `@utopia/core`'s dependencies on `src/shell`, which a package cannot have. `scripts/layers.json` (X1) is the bridge: WS2 regenerates it from package names, then removes it.

## CI and release impact

- `scripts/mirror.sh` (install from lock, core-guard on `RANGE`, gate): unchanged flow; `npm ci` installs workspaces. Needs: `core-guard` CORE list updated (WS4); the mirror snapshot includes `packages/*/package.json`; the Mirror-Of trailer logic is path-independent.
- `scripts/release.sh` / PLUMB2 (tag, resume): version stays the app version; `@utopia/core` has its own version in its `package.json`/changelog; `release.sh` reads it and prints it, adds no step. The release gate keeps the full suite.
- `check:pr` (FASTPR1, on lane/FASTPR1): `plan(files)` gains "affected packages" for typecheck/lint, keeps `vitest related`.
- CI `pr-fast` adds `tsc -b` cache (`actions/cache` keyed on lockfile + tsconfig hash); heavy jobs unchanged. EAS/native builds: unverified with workspace symlinks; WS1 builds one Android/iOS bundle locally before merging.

## Rollback

Each lane is revertable by one `git revert` (codemod commits are per package). If WS2's Metro pilot fails, stop at WS1 + X1 (option B) with nothing lost. WS4 is the only non-trivial rollback: revert the move commit plus the core-allow/CORE edits (owner commit); tombstone paths make the reverse mapping trivial.

[All decisions](index.md)
