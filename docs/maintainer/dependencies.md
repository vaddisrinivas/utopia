# Dependencies and licences

Back to the [maintainer guide](index.md). Why: [ADR 0009](../decisions/0009-libraries-over-handwritten-code.md), [ADR 0010](../decisions/0010-openpgp-lgpl-asset.md).

## Policy

- Prefer a maintained library at its latest stable version over our own code, wrapped thin. Check the registry before adding (`npm view <pkg> version time.modified`).
- Use `npx expo install <package>` for Expo and React Native packages so versions fit the SDK; never plain `npm install` for those.
- Native code in a dependency needs a development build; Expo Go only has its bundled modules.
- Never publish anything to npm: the workspaces are private.
- Remove a dependency when nothing imports it. `npm run knip` finds unused files, exports and dependencies, and CI runs it.
- Dependencies only the tools use belong in `packages/tools/package.json`; the spec's in `packages/spec/package.json`.

## Renovate

`renovate.json` extends the recommended config and:

- runs weekly, before 6am on Monday;
- groups Expo SDK packages (expo, `expo-*`, `@expo/*`, react-native and friends, react) into one PR;
- automerges patch and minor updates as PRs once CI is green;
- opens major updates as PRs that are never automerged;
- keeps the lockfile fresh with lockfile maintenance (automerged).

React Native stays on the version the Expo SDK pins. A package that peers on a different React or TinyBase version is pinned with `overrides` in `package.json`.

## Audit

`npm audit --audit-level=high` blocks CI. Fix, pin or override, and record a reason in the PR for any finding you cannot fix.

## Licences

Utopia itself is under the [Utopia Sustainable Use License](../../LICENSE) (fair-code).

| Where | Allowed |
| --- | --- |
| App and tools bundle | MIT, ISC, BSD-2/3, Apache-2.0, 0BSD, CC0, Unlicense, Zlib, BlueOak, Python-2.0, MPL-2.0 and a few dual-licence forms of these |
| LGPL | Only as a separate, unmodified, replaceable file, never inside our bundle |
| GPL, AGPL, unknown | Never |

On the `tools` branch, `npx tsx scripts/tools-licences.mts` bundles the tools, lists every package with licence and size (`--sizes`), and fails on anything else, and on an LGPL package found inside the bundle. Run it whenever the tools' dependencies change. Current special terms, with source links: [third-party code](../tools/THIRD-PARTY.md) (today: OpenPGP.js 6.x as `public/tools/openpgp.min.mjs`, loaded on first use through a same-origin module script).

Vendored schemas under `spec/a2ui-v1.0/` are Apache-2.0 (a2ui-project/a2ui); keep their notices.

## Upgrading the Expo SDK

1. Read the Expo changelog and the versioned docs for the new SDK; do not rely on memory ([AGENTS.md](../../AGENTS.md)).
2. `npx expo install expo@latest`, then `npx expo install --fix`, then `npx expo-doctor`.
3. Run the whole gate in [Release process](release.md), including the device matrix.
4. Regenerate native projects only through prebuild; never hand-edit `ios/` or `android/`.
