# ADR 0038: One repository, boundaries that make a split mechanical

- Status: Accepted
- Date: 2026-12-12

## Context

The owner wants one monorepo now that can be split later. Today code, apps, games and tools sit in one tree, with apps, tools and games also published on their own branches (ADRs 0016, 0017, 0024). Imports cross freely (tests read `apps/`, the bundler pulls every app in, tools import core helpers such as `csvCell`).

## Decision

Top-level areas, each with one direction of dependency:

| Area | Holds | May depend on |
| --- | --- | --- |
| `packages/spec` | the spec parts, converter, checker, LSP | nothing in the repo |
| shell (`src/`, `packages/native`, `modules/`, `plugins/`, `targets/`) | runtime, renderer, capabilities, bridges | `packages/spec` |
| `apps/`, `games/` | data only | the spec (by `"spec"` version), nothing else |
| `packages/tools` (tools branch) | tools | `packages/spec` and a published tool kit, not shell internals |

Rules, enforced by lint and knip in CI: no import from shell into `apps/` or `games/` except the build-time loader; tools import only `packages/spec` and their kit; `packages/spec` imports nothing local. A split is then `git filter-repo` per area, with the spec published as a package.

## Why

- Boundaries that are checked stay true; a later split costs a script, not a refactor.
- The direction (everything depends on the spec, the spec on nothing) is ADR 0036 and 0037 in code.

## Alternatives considered

- **Split now into several repositories.** Cross-cutting changes (spec + shell + every app) are frequent during 2.5; one repo keeps them one commit.
- **Move `src/` to `packages/shell` now.** Pure churn today; the lint gives the same guarantee, and the move can come with the split.

## Consequences

- The tools branch stops importing core files directly (the `csvCell` case); shared helpers move to the spec package or the tool kit.
- Tests that read `apps/` are allowed (they are the apps' tests), but shell source isn't.

Amended by [ADR 0097](0097-workspace-packages.md).
