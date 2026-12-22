# ADR 0113: Fold tiny packages into the packages that use them

- Status: Accepted
- Accepted by: owner (chat, 2026-12-21: "fix these", for the item "small packages: metrics, obs, connectors, sdk and wasm could be folders inside bigger packages")
- Date: 2026-12-21
- Related: ADR 0111, ADR 0112, docs/roadmap/reports/PKG1.md

## Context
metrics, obs, connectors, sdk and wasm are 50 to 300 lines each, each with its own package.json, README and contract test. Each has one natural user package, so a separate package adds a manifest and a layer node but no boundary.

## Decision
Move each into a folder of the host package that already depends on it and sits at or above every layer the moved code imports (for example packages/device/metrics). Fold one package per commit. Skip a fold when an external consumer of the name exists that cannot be updated in the same change, or when it would create a cycle. Backward compatibility: import specifiers change (`@utopia/metrics` becomes `@utopia/device/metrics`), behaviour does not.

## Why
Build rule 6, one way per thing: fewer manifests and layer nodes, same code and tests.

## Alternatives considered
- Leave them: keeps five manifests for 700 lines.
- Merge all into one new package: adds a package, the opposite of the goal.

## Consequences
- Package count drops by the number of folds done.
- Importers and tests change specifiers; the lockfile and node_modules symlinks need `npm install` by the owner.
