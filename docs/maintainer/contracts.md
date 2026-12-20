# Contracts

Back to the [maintainer guide](index.md). The generated list, schemas and per-contract pages are in [docs/contracts](../contracts/index.md); the machine-readable registry is `contracts/index.json`.

A **contract** is any format another program, device or release depends on. There are six surfaces: **app** (the app file, packs), **data** (sync content, backups, conflict records), **tool** (tool pack index, compat file, results, catalog), **action** (run links, MCP tools, workflow rules) **build** (`brand.json`, `app.json`, release file names) and **game** (the JSON a game engine reads, ADR 0028). Each is one entry in `contracts/registry.ts`: id, semver version, owner file, schema, compatibility rule, deprecation window, migration path and goldens.

## Rules

- **Minor** (x.Y.0): add something optional. Never remove, rename, narrow or make something required.
- **Major** (X.0.0): anything that would make a document that was valid before invalid or different. A major needs a `migrations` entry in the registry and a test that names the contract id and proves no data is lost moving forward. The old format stays readable.
- Local data always migrates forward without loss. Sync may refuse a newer format with a message (`Newer`), never merge it wrong.
- A published schema (`docs/contracts/<id>/<version>.schema.json`) is immutable. Changing a schema means a new version.
- Deprecation: see each contract's page; apps keep a deprecated field for 2 minor releases and 6 months.

## Changing a contract

1. Change the owner file and its shape (`contracts/schemas.ts`, or the schema file for the app format).
2. Bump the version in `contracts/registry.ts` (app format: `packages/spec/package.json`).
3. `npm run contracts:update` writes the new schema, pages, index and `packages/runtime/contracts.gen.ts`.
4. Add a golden under `contracts/goldens/<id>/<version>/`. Keep the old ones: they must keep validating against their own version.
5. `npm run contracts:check` (CI, blocking). It fails if the schema changed without a version, if a minor version removes or narrows anything, if a golden stops validating, or if a retired major has no migration and test.

Settings › Diagnostics lists every contract version this build reads and writes, and Copy diagnostics includes them.

## 2.8 additions (ADR 0083)

New contracts, all 1.0.0 and additive: `action.native-args` (webrtc.call, media.render, media.trim, audio.spatial, video.seek, haptic, speak), `app.video-bind`, `app.ar-physics`, `data.record-roles`, `action.relay-run`. Each has goldens under `contracts/goldens/<id>/1.0.0/`; the lanes that build the ops validate against them.
