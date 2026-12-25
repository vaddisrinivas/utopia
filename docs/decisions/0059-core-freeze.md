# ADR 0059: Freeze the core: the renderer, boot and the native ops never change for a feature

- Status: Accepted (owner, 2026-12-14: "we never ever want to touch core")
- Date: 2026-12-14

## Context

The owner's rule: "we never ever want to touch core". [ADR 0036](0036-thin-shell.md) already made every screen an app and the shell a parser plus the hardware, but `src/` still held the runtime (154 files in `src/utopia`, the network wrapper, the building-block registry), the navigation (a sidebar and a tab bar written in `_layout.tsx`) and the screens' glue next to the renderer. A feature could land anywhere in it, and a fix to the renderer was indistinguishable from a feature.

## Decision

**Core** is exactly this, and nothing else:

| Path | What it is |
| --- | --- |
| `src/renderer/` | the A2UI presenters: what a component looks like |
| `src/a2ui/` | the protocol: messages, surfaces, expressions, functions |
| `src/app/` | the routes and boot: `_layout.tsx` loads the spec and the apps, mounts the router and one navigation slot |
| `src/brand.ts`, `src/brandErrors.ts`, `src/profile.ts`, `app.config.ts` | who the app is and which natives it links |
| `packages/native/registry.ts` | the native-op registry, the one door to the hardware |

Everything else is **data or a package**: a JSON app in `apps/` (including `apps/system/`, the shell's own screens, and `apps/system/nav.utopia.json`, the navigation), or a package in `packages/` (`runtime`, `sync`, `device`, `ai`, `blocks`, `net`, `capabilities`, and the existing ones). New features are JSON apps or packages, never core.

A change to a core path needs an **Accepted** ADR, linked as `ADR NNNN` in the commit message, or an Accepted ADR that names the commit's hash (9 digits or more); the pull request body covers no commit (2026-12-22). `scripts/core-guard.mts` fails the pull request check (`ci.yml`), `scripts/mirror.sh` and `npm run check` when a commit in the range changes core without one.

`scripts/move-runtime.mts` keeps the split: it moves anything added under `src/utopia`, `src/net` or `src/capabilities` to its package and rewrites the imports. Run it after merging a lane that was started before this ADR.

## Why

A frozen core is a small, reviewable thing: the renderer and the protocol are the only code every app depends on, so a change there is a change to every app on every device. Putting that behind an ADR makes it a decision, not a drive-by. Putting the rest in packages gives each area its own size budget (`scripts/size-budget.json`) and its own tests, and keeps `src/` shrinking as screens become apps.

## Alternatives considered

- **Only a CODEOWNERS rule.** It asks for a reviewer, not for a recorded reason, and does not run on a local snapshot.
- **Freeze `src/shell` too.** The shell's logic (library, sync, settings glue) still has screens to turn into apps; freezing it now would freeze the part that should be shrinking. It stays in `src/` under a budget, and moves out as it empties.
- **Leave the runtime in `src/`.** Then `src/` cannot have a budget that means "core".

## Consequences

- Imports in the renderer and the shell now point at `packages/<area>/`; the codemod keeps them right when other lanes merge.
- A fix to the renderer needs a short ADR (or a link to an Accepted one): the cost is the point.
- Navigation is a system app: the sidebar and the tab bar are drawn by the renderer from `apps/system/nav.utopia.json`; which one shows by window class is declared there. `src/shell/NavSlot.tsx` only supplies the safe area and reads that declaration.
- Accepted by the owner on 2026-12-14.

- 2.8 (ADR 0083): code baseline reset to 90753 in `scripts/size-budget.json`; legacy-path removal needs an ADR in 2.9.
- Enforcement (ADR 0090): core access only through `docs/decisions/core-allow.yaml`, owner-only; the `src` ceiling only ratchets down; no lane id is exempt.
