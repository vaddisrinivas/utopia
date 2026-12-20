# Packages and folders

Back to the [contributor guide](index.md).

| Path | What it owns | Notes |
| --- | --- | --- |
| `src/a2ui/` | A2UI v1.0 protocol core: types, message processor, JSON Pointer, expressions, basic functions | No React. See [ADR 0018](../decisions/0018-a2ui-web-core-engine.md) |
| `src/renderer/` | The surface, the basic catalog, Utopia's components, the kit (`kit.tsx`), theme, motion | Presenters only |
| `packages/runtime/`, `sync/`, `device/`, `ai/`, `blocks/` (was `src/utopia`) | Package format re-exports and validation, runtime, device bridge (`device.ts`), signing, sync (`crdt.ts`, `sync.ts`, `nostr.ts`), folder sync, workflows (`flows.ts`), registry, agent, AI client, MCP and OAuth glue | `package.ts` has the highest fan-in |
| `src/app/` | expo-router screens: home, app, create, chat, settings, open, scan, share, discover, inbox, data, docs | Routes only; non-route code lives elsewhere |
| `src/shell/` | Shell components and logic: chat, folders, settings catalog, system apps (`sys`), the docs viewer (`docs/`) | |
| `packages/spec/` | `@utopia/spec` workspace: JSON Schema, format constants (`src/format.ts`), types, the `utopia-check` CLI | [ADR 0008](../decisions/0008-npm-workspaces.md) |
| `packages/tools/` | `@utopia/tools` workspace: 1,115 offline tools as glue over libraries; `list.json`, `register.ts`, the host for phones, web and Mac | Loaded on demand; [ADR 0017](../decisions/0017-tools-on-demand-own-branch.md) |
| `packages/native/` | The native op table (`registry.ts`, `defineNative`; 2.8 ops via `registerOps2_8`, typed `unsupported` until a lane adds a run), device features, widgets, players, secrets, share | Per-platform `.web`/`.native` splits |
| `packages/runner/` | The always-on runner and the MCP server, driving the same device code as a phone in the background | [Runner guide](../guide/runner.md) |
| `packages/connectors/` | Connector catalogue (ids, auth shapes) | Reference is generated from it |
| `packages/import/` | Importers: Notion, Todoist, Keep, Apple Notes, CSV | |
| `packages/drime/` | Drime client and store | |
| `packages/forge/` | Compiles `specs/*.jsonl` into apps | `npm run forge` |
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
- `packages/device/mediaNative.ts` registers `media.trim` (WAV, no codec) and `media.render` (typed `unsupported` until an engine exists) on load.
- `packages/device/tally.ts` emits `app.open`, `record.save`, `create.done` counters; counted only after the person opts in (privacy guide).
- Sharing with a blank relay uses `DEFAULT_RELAY` (`people.start` relay is optional).

Wear screens (`plugins/wear`): lists use Scaffold with TimeText (scrolls away in the app list), a position indicator and, on glances, a vignette. A tile's tap target must be an exported activity, or the tile host drops the tap silently (`AppGlance` is exported for that reason). Icon-named buttons from app JSON are drawn as glyphs (`glyph` in `Apps.kt`).
