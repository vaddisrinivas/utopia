# ADR 0024: Games live on their own branch

- Status: Accepted (owner)
- Date: 2026-12-12

## Context

[ADR 0023](0023-3d-ar-vr-games.md) adds games (2D, 3D and AR) built from the same data-only apps. They will grow in number and weight (models, sounds), like the apps catalog that [ADR 0016](0016-apps-on-their-own-branch.md) moved off the code branch.

## Decision

- Games live in a top-level `games/` folder, laid out like `apps/`. 3D and AR apps that aren't games stay in `apps/`, in the new category "3D & AR".
- `scripts/publish.mts --kind games` signs them and publishes them to the `games` branch with the same key, signed index, transparency log and README. `--kind apps` is the default and is unchanged. Games ship no packs.
- The Pages workflow checks `games` out into `public/catalog-games`, tolerating a missing branch. The web build reads both indexes. Phones ship `games/` in the binary, like `apps/`.
- Discover files anything from a games index (and any app in the new category "Games") under a Games chip. A games index is an ordinary app source: it can be added in Settings → App sources, and installing a game is installing an app (signature check, pinned publisher, permission screen).
- Every check that walks `apps/` also walks `games/` (`scripts/lib/catalog.ts`).

## Why

- A different release rhythm and size, and no reason to bloat the apps branch or code history.
- Reusing the script and the source mechanism means no second trust path.

## Alternatives considered

- **Games in `apps/`**: one branch, but the catalog's weight and churn grow, and games cannot be shipped or hidden apart from the apps.
- **A second script**: duplicates signing and the index.

## Consequences

- Publishing games needs the signing key, the same as apps. The first publish creates the remote branch ([release process](../maintainer/release.md#mirror-to-public-main)).
- A fork without a `games` branch ships with no games from the web build.

[All decisions](index.md)
