# Architecture

Back to the [contributor guide](index.md).

## In one picture

```mermaid
flowchart TB
  subgraph Shell["Shell: Expo / React Native (src/app, src/shell)"]
    Home[Home, Ask bar, Settings, consent]
  end
  subgraph Core["Runtime (packages/runtime, sync, device, ai, blocks)"]
    Pkg["package.ts: parse + check() + gate()"]
    RT["runtime.ts: actions, computed, data"]
    Ch["channel + registry: actions callable from outside"]
    Sync["sync: crdt.ts, sync.ts, nostr.ts, folder.ts"]
    Flows["flows.ts: workflows"]
    Agent["agent.ts: Ask Utopia"]
  end
  subgraph Proto["A2UI (packages/a2ui)"]
    Proc["processor, JSON Pointer, expressions"]
  end
  subgraph Render["Renderer (packages/core)"]
    Cat["basic catalog + Utopia components + kit"]
  end
  subgraph Pkgs["Workspaces and packages"]
    Spec["packages/spec: schema, format, utopia-check"]
    Tools["packages/tools: 1,115 tools"]
    Native["packages/native: device ops"]
    Runner["packages/runner: headless runner, MCP server"]
    Conn["packages/connectors, import, drime, forge, types"]
  end
  subgraph Hosts["Platform hosts"]
    Mac["desktop/mac: Swift WKWebView shell + op registry"]
    Mods["modules/, plugins/: native modules and config plugins"]
  end
  Shell --> Core
  Core --> Proto --> Render
  Core --> Spec
  Core -- "native(kind)" --> Gate{gate: permission + hosts}
  Gate --> Native
  Native --> Mods
  Native --> Mac
  Core -- "toolhost.ts, on demand" --> Tools
  Core <--> Sync
  Runner --> Core
```

## How an app file becomes a screen

1. **Parse and check.** `parsePackage` reads the JSON; `check()` (in `@utopia/spec`, re-exported by `packages/runtime/package.ts`) rejects a bad file before install: unknown component, bad data path, over a limit, a `theme`. Unknown keys warn but never block.
2. **Consent.** The consent screen lists permissions, hosts and cross-app reads; install gates also verify the ed25519 signature and the pinned publisher ([sign.ts](../guide/publisher-keys.md)).
3. **Run.** `AppRuntime` (`runtime.ts`) holds the data model and runs actions (`set`, `add`, `inc`, `if`, and more), `computed` values and pure functions.
4. **Describe.** The A2UI processor (`packages/a2ui`, no React) turns messages plus data into a component tree and resolves `@path` bindings.
5. **Render.** `packages/core` maps each component to a presenter: the basic catalog, Utopia's own (Stat, Chart, Progress, Board) and the kit (`kit.tsx`: calendars, maps, QR, markdown, video and so on, mostly thin wrappers over libraries).
6. **Act.** A button fires an event; the runtime runs its action. A `native` op passes `gate()`: the permission must be declared, `fetch` must be `https` to a declared host. Then it runs in `packages/native` (Expo modules, or the Mac ops).

## Layers and what each may import

| Layer | Folder | Knows about |
| --- | --- | --- |
| Protocol | `packages/a2ui/` | Nothing of Utopia or React |
| Presenters | `packages/core/` | The protocol, themes, libraries |
| Core (frozen, ADR 0059) | `packages/core/`, `packages/a2ui/`, `src/app/`, `packages/native/registry.ts` | Renderer, protocol, boot, native registry |
| Runtime | `packages/runtime/`, `sync/`, `device/`, `ai/`, `blocks/` | App format, runtime, library, sync, assistant |
| Packages | `packages/*` | Core contracts only (the core does not import tools) |
| Shell | `src/app/`, `src/shell/` | Everything above |
| Hosts | `desktop/mac`, `modules/`, `plugins/` | Platform APIs |

The tools are optional: `packages/tools/register.ts` plugs in through one hook (`packages/runtime/toolhost.ts`) and one import in `src/app/_layout.tsx`. Leave it out and Utopia has no tools. On phones tools run in a hidden web view, off the UI thread; on the web and Mac they run in place. [Tools as glue](../design/tools-glue.md).

## Data and sync

- **Local storage** is synchronous behind a mirror (IndexedDB on the web, the native store on phones), so saves are fast and failed saves show a banner. A save asks for the storage lock at once and a new page waits for that queue before reading, so leaving right after a tap loses nothing.
- **Sync** merges per cell with a TinyBase `MergeableStore`, stamped by edit time, sealed with AES-GCM, and carried by a transport: Nostr (default), an HTTP relay, a folder, Google Drive, Drime or WebDAV. See [Everywhere](../design/everywhere.md), [ADR 0004](../decisions/0004-tinybase-crdt-over-nostr.md), [ADR 0005](../decisions/0005-end-to-end-encryption.md).
- **Workflows** (`flows.ts`) run on save, on a timer, on battery, network or place changes and on connector polls; the headless [runner](../guide/runner.md) drives the same code.
- **Shared data between apps** is declared (`shares`, `reads`, `writes`, `subscribes`), consented, and read through a mount (`/$apps/app/list`); see [the data channel](../design/channel.md).

## Outside callers

One typed list of what apps can do, the [action registry](../design/actions.md) (`packages/runtime/registry.ts`), feeds action links, workflows, Siri and Shortcuts, Android app actions and the MCP server. Add an action once and every caller sees it. MCP both ways: [design](../design/mcp.md), [ADR 0011](../decisions/0011-mcp-sdk.md).

## Harness or app

Wording: front desk, 2026-12-22

1. There is only one of it, or apps would compete for it (clock, notifications, camera, storage, network, keys): harness.
2. Two apps doing it differently would confuse or harm the person (zone, week start, currency, language, undo, delete, permission wording): harness.
3. It only has meaning inside one app (what a habit is, when a bill counts as late): app.
4. Mixed: the app says what it wants, the harness decides how it is done safely for all; an app may differ only by saying so openly in its JSON, never by its own copy of the mechanism.

## Where to read next

[Packages and folders](packages.md), [Adding things](adding.md), [Core in 2,000 lines](../design/core-2k.md), [Parity across web, iOS and Android](../design/parity.md).
