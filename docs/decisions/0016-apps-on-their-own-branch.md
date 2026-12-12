# ADR 0016: Apps live on their own branch (the signed catalog)

- Status: Accepted
- Date: 2026-12-06 (from the commit history)

## Context

More than a thousand apps ship with Utopia. Their signed catalog changes far more often than the code and should not bloat code history or the code branch.

## Decision

Apps are signed with ed25519 and published by `scripts/publish.mts` from a machine holding the key (`.utopia-key`, never committed) to an `apps` branch (an index plus files). The Pages workflow checks that branch out into `public/catalog` and ships it with the web app; a fork without one ships the web app with no catalog. The source of truth for app JSON stays in `apps/` and `specs/` in the code repo.

## Why

- Code history stays readable, and catalog updates do not need a code release.
- Signing happens where the key is, not in CI.

## Alternatives considered

- **Catalog in the code branch**: noisy history, key-handling in CI.
- **A separate repository**: more to keep in step.

## Consequences

- Devices pin the publisher per app; see [publisher keys](../guide/publisher-keys.md).
- Games follow the same pattern on a `games` branch: [ADR 0024](0024-games-on-their-own-branch.md).
- How the public mirror and the apps branch relate: [release process](../maintainer/release.md#mirror-to-public-main).

[All decisions](index.md)
