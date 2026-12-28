# Packages and folders

Back to the [contributor guide](index.md).

| Path | What it owns | Notes |
| --- | --- | --- |
| `packages/a2ui/` | A2UI v1.0 protocol core: types, message processor, JSON Pointer, expressions, basic functions | No React; was `src/a2ui`. See [ADR 0018](../decisions/0018-a2ui-web-core-engine.md) |
| `packages/core/` | The surface, the basic catalog, Utopia's components, the kit (`kit.tsx`), the extension registry (`registry.ts`), motion | Presenters only; was `src/renderer` ([ADR 0098](../decisions/0098-core-into-packages.md)) |
| `packages/theme/` | Design tokens and the live theme (`theme.ts`, `dtcg.ts`, `trialStore.ts`) | Moved out of core so `device`, `native` and `kit` can read it without importing core (cycle 0, ADR 0098) |
| `packages/runtime/`, `sync/`, `device/`, `ai/`, `blocks/` (was `src/utopia`) | Package format re-exports and validation, runtime, device bridge (`device.ts`), signing, sync (`crdt.ts`, `sync.ts`, `nostr.ts`), folder sync, workflows (`flows.ts`), registry, agent, AI client, MCP and OAuth glue | `package.ts` has the highest fan-in |
| `src/app/` | expo-router screens: home, app, create, chat, settings, open, scan, share, discover, inbox, data, docs | Routes only; non-route code lives elsewhere |
| `src/shell/` | Shell components and logic: chat, folders, settings catalog, system apps (`sys`), the docs viewer (`docs/`) | |
| `packages/spec/` | `@utopia/spec` workspace: JSON Schema, format constants (`packages/spec/src/format.ts`), types, the `utopia-check` CLI | [ADR 0008](../decisions/0008-npm-workspaces.md) |
| `packages/tools/` | `@utopia/tools` workspace: 1,115 offline tools as glue over libraries; `list.json`, `register.ts`, the host for phones, web and Mac | Loaded on demand; [ADR 0017](../decisions/0017-tools-on-demand-own-branch.md) |
| `packages/native/` | The native op table (`registry.ts`, `defineNative`; 2.8 ops via `registerOps2_8`, typed `unsupported` until a lane adds a run), device features, widgets, players, secrets, share | Per-platform `.web`/`.native` splits |
| `packages/runner/` | The always-on runner and the MCP server, driving the same device code as a phone in the background | [Runner guide](../guide/runner.md) |
| `packages/connectors/` | Connector catalogue (ids, auth shapes) | Reference is generated from it |
| `packages/import/` | Importers: Notion, Todoist, Keep, Apple Notes, CSV | |
| `packages/drime/` | Drime client and store | |
| `packages/forge/` | Nothing now: only its `package.json`, which the lockfile names. The TypeScript SDK is on the `tools` branch | [ADR 0067](../decisions/0067-app-spec-3.md) |
| `packages/types/` | Shared data type registry as JSON | Data, not code |
| `packages/profiles/` | Build profiles (for example `slim.json`) | |
| `apps/` | Every app, one `.utopia.json` each, plus `apps/system` (Settings sections as A2UI packages) | Source of truth |
| `specs/`, `packs/` | App specs for forge; packs that install several apps and rules at once | |
| `spec/` | Vendored A2UI v1.0 schemas (Apache-2.0) | |
| `desktop/mac/` | The Swift Mac shell: `main.swift`, `site.swift`, `bridge.swift`, `ops/*.swift` | [ADR 0007](../decisions/0007-swift-mac-shell.md) |
| `modules/`, `plugins/` | Local native modules (modes, nearby, pin, sms, voice) and Expo config plugins (gradle, modes, nearby, surfaces, voice, wear) | |
| `scripts/` | Forge, publish, relay, docs generator, device checks, release scripts, licence gate | |
| `test/` | Vitest tests, goldens and screenshot baselines | [Testing](testing.md) |
| `docs/` | These docs | [Map](../index.md) |
| `brand.json`, `app.json`, `app.config.ts` | Brand and Expo config | Forks edit these ([fork guide](../guide/fork.md)) |

## Device wiring (WR3)
- `packages/native/mediaNative.ts` registers `media.trim` (WAV, no codec) and `media.render` (typed `unsupported` until an engine exists) on load.
- `packages/device/tally.ts` emits `app.open`, `record.save`, `create.done` counters; counted only after the person opts in (privacy guide).
- Sharing with a blank relay uses `DEFAULT_RELAY` (`people.start` relay is optional).

Wear screens (`plugins/wear`): lists use Scaffold with TimeText (scrolls away in the app list), a position indicator and, on glances, a vignette. A tile's tap target must be an exported activity, or the tile host drops the tap silently (`AppGlance` is exported for that reason). Icon-named buttons from app JSON are drawn as glyphs (`glyph` in `Apps.kt`).

The format's connector, contributes, model and session types live in `packages/spec/src/parts.ts`, so `@utopia/spec` imports nothing from other packages; runtime and sync re-export them.

`@utopia/core` and `@utopia/a2ui` (ADR 0098) replace `src/renderer` and `src/a2ui`. Cycle breakers: the block packs (`blocks.ts`) live in `packages/spec/src`, the toast channel in `packages/util/toast.ts`, `SkiaDraw.tsx` in `packages/native`, the extension registry in `packages/kit/registry.ts`; `@utopia/kit` (the extension components) is imported by `src/shell/host.ts`, not by core.

Eleven one-line re-export stubs are gone (ADR 0097, lane CA1): `contracts/schemas.ts`, `contracts/registry.ts` and `src/app/_layout.tsx` import the owner paths and every contract `owner` names the real file; `scripts/pkg-graph.mjs` BLOCKED keeps only `device/nativeExports`, `runtime/natives`, `core/utopiaCatalog`, `core/basicCatalog` (each still hides a cycle edge).

Shared helpers live once in `packages/util` (`hash.ts`: `hash32`, `sha256hex`, `hex`; `date.ts`: `localDay`); `device/sharing.ts`, `runtime/manifest.ts`, `native/calendarContacts.ts` are seams moved out of oversize files (`device.ts` and `package.ts` re-export theirs, so importers are unchanged).

Invite, share, sync, workspace and live codes are found in pasted text by one function, `findCode` in `packages/runtime/session/findcode.ts` (re-exported by `runtime/onebox`); it sits in `runtime` so `onebox` can use it without a `runtime` to `sync` cycle.

Haptics have one table, `packages/util/feel.ts` (`HAPTIC_MS`). Pick a kind by its meaning: `select` a selection changed, `light` a plain tap, `medium` a drag snapped or a sheet settled, `heavy` a hard stop or a big action landed, `success` something was saved or finished, `warning` something was taken away, `error` an action failed. The phone `haptic` op reads the table, and a toast that takes something away carries Undo (`toast(msg, undo)`; `metrics().clear()` returns its undo).
