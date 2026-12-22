# What Utopia owns vs uses

Back to the [contributor guide](index.md). Moved from the README. The reasoning is in [ADR 0009](../decisions/0009-libraries-over-handwritten-code.md).


| Utopia owns | Utopia uses |
| --- | --- |
| The shell: home, app screen, settings, consent | Expo and React Native |
| The runtime and the app format (`package.ts`) | A2UI v1.0 protocol (vendored schemas) |
| The app check and the permission gate (`check()`, `gate()`) | |
| The workflow runner (`flows.ts`) | |
| A2UI presenters: the catalog and the kit | |
| Native glue: `device.ts`, `packages/native/`, the Mac shell and its ops | `expo-widgets`, `expo-secure-store` and other Expo modules |
| Sync: what travels, edit-time stamps, sealing, transports, conflict notes | TinyBase (the CRDT merge); `@noble/*` (AES-GCM, hashes, curves) |
| Sign-in: the connector format, token refresh, consent | `expo-auth-session` (PKCE, the code trade) |
| MCP: connector ops, the tools Utopia offers, the bearer gate | `@modelcontextprotocol/sdk` (client and server) |
| Tools: the glue that registers 1,115 tools and runs them off the UI thread | CyberChef, `@cantoo/pdf-lib`, `openpgp` (LGPL, separate file), `papaparse`, and more |
| Number and text formatting in the renderer | `@formatjs/intl-pluralrules` (plural rules) |

Libraries are checked for licences on every tools build (`scripts/tools-licences.mts` on the `tools` branch). Versions are in `package.json`.

## Touching core (ADR 0090)

A lane may change core (the paths in `scripts/core-guard.mts`) only if `docs/decisions/core-allow.yaml` has an `open` entry for its exact id, covering those paths, and the lane's net core lines against its merge-base stay within `maxNet`; `scripts/lane.sh check` fails with the number otherwise. Only the owner edits that file (agents are denied; commits need `Approved-by: owner`). The `src` ceiling lives there too and only ratchets down after merges; raising it needs an owner `budget.raises` entry. Prefer an extension point (a `visible` binding, theme tokens, a JSON app) over a core edit. `lane.sh check` also always runs the tests in `scripts/always-tests.txt`.

## Core fitness ratchets (CORE3)

`test/core-fitness.test.ts` freezes the shape of the core (`packages/core`, `packages/a2ui`, `src/app`, `packages/util/brand*.ts`, `scripts/profile.ts`, `app.config.ts`, `packages/native/registry.ts`) at today's numbers. Ceilings and a `why` each live in `test/core-fitness.json`; counting is plain line regexes over `git ls-files` (tests and `.gen.` files excluded), about 1 s.
- Line limit: no core file over 500 lines, except frozen ones (`fileLines`), which may only shrink; a frozen entry that no longer matches the file fails the test, so lower it.
- Ceilings: shell imports (renderer, app), `Platform.OS`, literal style numbers and hex colours (outside `theme.ts`), DOM access in the renderer (outside `*.web.*`). `packages/a2ui` may import only itself, `packages/spec` and npm packages.
- Lowering a ceiling is free. Raising one needs an owner-signed `core-allow.yaml` entry (CORE1) and an ADR. Keep this test in CORE1's always-run list.
