# App-file schema versions and deprecation

Back to the [maintainer guide](index.md).

## Where the schema lives

The spec 2 app schema (`packages/spec/v2/app.schema.json` and its parts, bundled by `packages/spec/bin/bundle.mts`), versioned by `packages/spec/package.json`. The Pages build (`scripts/pages.mjs`, `scripts/spec-urls.mjs`) publishes three stable URLs per release:

| URL | Means |
| --- | --- |
| `/spec/v1.json` | latest 1.x: always the newest compatible schema |
| `/spec/v1.6.json` | latest 1.6.x patch |
| `/spec/v1.6.1.json` | exactly this release, never changes |

Point an editor at the one that matches how much you want to move: `v1.json` to follow, `v1.6.1.json` to pin. Each file's `$id` is its own URL (when the site has a domain) and carries `x-version`.

## Semver rules (spec package)

- **Patch**: a clarified description, a tighter message, a bug fix in `check()` that only rejects files that never worked.
- **Minor**: a new optional key, component, op, permission or `needs` feature. Every old file stays valid. Old runtimes must refuse an app that `needs` the new feature, never mis-run it.
- **Major** (`utopia-v2`): removes or retypes anything. A major gets a new schema file and runs beside v1 for the whole deprecation window below.

## Deprecation policy

1. **Announce**: the change is listed in the release notes and `docs/reference/app-file.md` marks the key *deprecated since x.y*, with its replacement.
2. **Warn** (at least two minor releases, and 6 months): `check()`/`lint()` report a warning naming the replacement; the file still runs. `utopia-check` exits 0.
3. **Remove** only in the next major. Until then a deprecated key is still read, written back unchanged, and exported unchanged.
4. A data shape change ships with a `dataVersion` migration (`src/utopia/package.ts`), so an old app's saved data upgrades on open.

Keys currently on this path: none. Add a row here when one enters step 1.
