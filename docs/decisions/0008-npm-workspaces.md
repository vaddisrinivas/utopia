# ADR 0008: npm workspaces for the spec and the tools

- Status: Accepted
- Date: 2026-12-11 (from the commit history)

## Context

The repo grew optional, heavy or reusable parts: the built-in tools (1,115, with many libraries) and the app format with its checker. The owner chose to split them without new repositories.

## Decision

Root `package.json` declares `workspaces`: `packages/spec` (`@utopia/spec`: the JSON Schema, format constants, types and the `utopia-check` CLI) and `packages/tools` (`@utopia/tools`: the tools, with the dependencies only they use). Both are private; nothing is published to npm. `packages/runtime/package.ts` re-exports the spec so its many importers do not change.

## Why

- The core's dependency list stays short and the tool libraries stay out of it.
- One lockfile, one install, one CI.
- Others can run `utopia-check` without the app.

## Alternatives considered

- **Separate repositories**: versioning and release overhead for one maintainer.
- **Publish to npm**: a public API to keep stable; not wanted now.

## Consequences

- Metro and vitest must resolve workspace packages; CI covers both.
- The tools workspace is the unit that could move to its own branch ([ADR 0017](0017-tools-on-demand-own-branch.md)).

[All decisions](index.md)

Amended by [ADR 0097](0097-workspace-packages.md).
