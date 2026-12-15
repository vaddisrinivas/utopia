# Catalog review and third-party sources

Back to the [maintainer guide](index.md).

## What "trusted" means

A **source** is a list of apps at an https URL. A source is only a list: it cannot widen an app's permissions, skip the install prompt or replace an app you already have. What an installed app may do is decided by its declared permissions, the gate (`gate()` in `packages/runtime/package.ts`) and your per-app switches in Settings › Privacy.

## Adding a third-party source

- Only https links. The first signed index a device sees from a source pins that source to its key; a later index signed by another key, or unsigned, or older (`at` goes back), is refused and the last good list stays (`library.refresh`).
- Apps in an unsigned source still ask before they install, and show "Not signed" with the permissions they want.
- An administrator can allow only named sources with a managed policy (`sources`, `packages/runtime/policy.ts`).
- Before adding one: who runs it, what key it is pinned to (Settings › App sources shows the fingerprint), and whether you trust that publisher with the permissions its apps ask for.

## The Utopia catalog

1. Every catalog change is a pull request. CI runs `npm run review:catalog` (`scripts/review-catalog.mts`): schema and `check()`, permissions against what the app's actions need, declared hosts only https, no hidden `native` ops beyond the declared permissions, size limits, a sign-off record. A failure blocks the merge.
2. A maintainer signs off. The sign-off (reviewer, date, app revision) is written into the catalog's signed index as `reviews`, so a client can show "reviewed" and a forged review fails the index signature.
3. `scripts/publish.mts` appends every signed index hash to `catalog/transparency.log` (append-only, one JSON line per release: `at`, `sha256`, `prev`). The `prev` chain means a rewritten history is visible. Clients can compare the index they were served with the log published on Pages.

**Reputation** (which publishers get faster review, how reports lower trust) is an owner policy decision, not code: nothing here ranks publishers.
