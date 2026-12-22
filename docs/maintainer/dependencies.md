# Dependencies and licences

Back to the [maintainer guide](index.md). Why: [ADR 0009](../decisions/0009-libraries-over-handwritten-code.md), [ADR 0010](../decisions/0010-openpgp-lgpl-asset.md).

## Policy

- Prefer a maintained library at its latest stable version over our own code, wrapped thin. Check the registry before adding (`npm view <pkg> version time.modified`).
- Use `npx expo install <package>` for Expo and React Native packages so versions fit the SDK; never plain `npm install` for those.
- Native code in a dependency needs a development build; Expo Go only has its bundled modules.
- Never publish anything to npm: the workspaces are private.
- Remove a dependency when nothing imports it. `npm run knip` finds unused files, exports and dependencies, and CI runs it.
- Dependencies only the tools use belong in `packages/tools/package.json`; the spec's in `packages/spec/package.json`.

## Pinning

One rule per kind of dependency:

| What | How it is pinned | Why |
| --- | --- | --- |
| Expo and React Native packages | `~` (patch updates) as `npx expo install` writes them | The SDK fixes the set that works together |
| Libraries we depend on for security or file formats (`@noble/*`, `nostr-tools`, `tinybase`, `yaml`, `markdown-it`, `cyberchef`, ...) and the AI SDK | exact, or `^` where the maintainers follow SemVer and a person reviews every bump (Renovate never automerges these) | An unnoticed change there changes what we ship |
| Everything else | `^` | Renovate and the lockfile do the pinning |
| GitHub Actions | a commit SHA, tag in a comment | A moved tag cannot change what CI runs |
| Downloaded binaries in CI (gitleaks) | version plus sha256 | Same |

`package-lock.json` is always committed and CI installs with `npm ci`, so what runs is what was reviewed. `engines.node` and `.nvmrc` name the Node line (22; CI also runs the tests on 24). `npm audit signatures` checks every installed package's registry signature, and `npm ls` must stay clean: a peer-range conflict is fixed in the PR that causes it (eslint is on 9.x because `eslint-config-expo`'s plugins do not accept 10 yet).

## Renovate

`renovate.json` extends the recommended config and:

- runs weekly, before 6am on Monday;
- groups Expo SDK packages (expo, `expo-*`, `@expo/*`, react-native and friends, react) into one PR;
- pins Actions by digest (`helpers:pinGitHubActionDigests`) and automerges digest and patch updates, minors of dev dependencies and of Actions, once CI is green;
- never automerges majors, runtime-dependency minors, or the signing, sync and CRDT libraries (`@noble/*`, `nostr-tools`, `tinybase`);
- keeps the lockfile fresh with lockfile maintenance (automerged).

React Native stays on the version the Expo SDK pins. A package that peers on a different React or TinyBase version is pinned with `overrides` in `package.json`.

## Audit

`npm audit --audit-level=high` blocks CI. Fix, pin or override, and record a reason in the PR for any finding you cannot fix.

## Licences

Utopia itself is under the [PolyForm Noncommercial 1.0.0](../../LICENSE); commercial use only by the owner ([COMMERCIAL.md](../../COMMERCIAL.md)).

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

## Pinning policy

- **Exact versions** (no `^` or `~`) for everything that touches crypto, CRDT or sync: `tinybase`, `nostr-tools`, `ai`, and `@noble/ciphers`, `@noble/curves`, `@noble/hashes`. A change to any of them is a reviewed PR with the sync and crypto tests run.
- **Caret ranges** for the rest, with Renovate's rules above.
- Expo and React Native follow the SDK ([Expo upgrade playbook](expo-upgrade.md)).
- `npx vitest run test/deps-policy.test.ts` enforces the exact list. A new package in the list needs a line here.

## Security overrides

- `plist` is overridden to `5.0.1` (GHSA-rwwr-mcmf-whxp). It only reaches prebuild tooling (`xcode` > `simple-plist`), not app bundles. `test/plist-override.test.ts` proves `simple-plist` still works on the ESM-only release (needs Node's `require(esm)`; the repo requires Node 26). Drop the override once `simple-plist` depends on `plist` >= 5.0.1.

## Deprecations and skipped tests

- Deprecated app-file keys: [deprecation policy](deprecation.md).
- Skipped or todo tests: [testing](../contributor/testing.md#skipped-tests).

## Shell defaults as data (DATA1)

AI model defaults and prices live in `packages/ai/providers.json`; the prompt example app in `packages/ai/example.utopia.json`. Edit the JSON, not code.
