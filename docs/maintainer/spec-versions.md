# App-file schema versions and deprecation

Back to the [maintainer guide](index.md).

## Where the schema lives

The spec 2 app schema (`packages/spec/v2/app.schema.json` and its parts, bundled by `bundleV2()` in `packages/spec/src/validate.ts`), versioned by `packages/spec/package.json`. `npm run contracts:update` publishes it once, as the contract `app.file`: `/contracts/app.file/<version>.schema.json` (exact, never changes), `latest.schema.json` and `v<major>.schema.json` (what an app's `$schema` names). The part ids are bundle-local, so the file needs no other address.

The Pages build (`scripts/pages.mjs`) also copies that file to the older stable names:

| URL | Means |
| --- | --- |
| `/spec/v2.json` | the current schema |
| `/spec/v2.1.json` | the current minor |
| `/spec/v2.1.0.json` | exactly this release |

## Semver rules (spec package)

- **Patch**: a clarified description, a tighter message, a bug fix in `check()` that only rejects files that never worked.
- **Minor**: a new optional key, component, op, permission or `needs` feature. Every old file stays valid. Old runtimes must refuse an app that `needs` the new feature, never mis-run it.
- **Major** (`utopia-v2`): removes or retypes anything. A major gets a new schema file and runs beside v1 for the whole deprecation window below.

## Deprecation policy

1. **Announce**: the change is listed in the release notes and `docs/reference/app-file.md` marks the key *deprecated since x.y*, with its replacement.
2. **Warn** (at least two minor releases, and 6 months): `check()`/`lint()` report a warning naming the replacement; the file still runs. `utopia-check` exits 0.
3. **Remove** only in the next major. Until then a deprecated key is still read, written back unchanged, and exported unchanged.
4. A data shape change ships with a `dataVersion` migration (`packages/runtime/package.ts`), so an old app's saved data upgrades on open.

Keys currently on this path: none. Add a row here when one enters step 1.
