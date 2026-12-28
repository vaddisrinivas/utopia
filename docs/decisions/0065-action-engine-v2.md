# ADR 0065: Action engine v2: everything is run(capability, args, caller)

- Status: Accepted (owner, 2026-12-15: approved the 2.7 plan, "go alllanes")
- Date: 2026-12-15

## Context

[ADR 0041](0041-capabilities-as-tools.md) named one engine, `run({ cap, args, caller })`, and `packages/runtime/capabilities.ts` implements it for plugins, app actions and native calls. Data, files and config still reach storage through separate paths (device and appsettings code), so consent, limits and logging are not in one place and the AI/MCP cannot call them as tools.

## Decision

Amends 0041. The signature, in `spec/v3/capability.ts`:

```ts
type Run = <T>(capability: string, args: unknown, caller: Caller) => Promise<Result<T>>;
```

- The runtime is three steps: **validate** (args against the capability's schema) → **route** (find the handler: this device, a runner, a remote; consent and policy checked here) → **run** (then validate and log the result).
- These go through it, as capabilities with zod arg schemas: `data.read`, `data.write`, `data.query`, `data.aggregate`, `file.read`, `config.read`, `config.write`, and tool ops (`tool.call`). Buttons, workflows, AI, MCP, links and other apps use no other path.
- `Caller` keeps 0041's kinds (app, flow, ai, mcp, link, guest, session, job, device) and gains an optional `workspace` ([ADR 0062](0062-workspaces.md)) so grants resolve per workspace.
- `Result` is `{ ok, value, text? } | { ok: false, code, text, debug? }`; `text` is plain words, `debug` is developer-only ([ADR 0064](0064-plain-words.md)).
- Storage-facing capabilities call the adapter ([ADR 0066](0066-storage-adapter.md)); the existing plugin `offer/call` stay as a thin wrapper over `run`.
- No new permission kinds: `data.*`/`file.read`/`config.*` reuse the app's declared permissions; reads of another app's data need that app's declared capability.

## Why

One door means consent, limits, logging and plain errors are written once, and any data operation is automatically an AI/MCP tool.

## Alternatives considered

- Keep per-feature paths and add logging to each: five places to get wrong.
- Let `data.*` bypass consent for the app's own data: breaks the per-caller rule for AI and links.

## Consequences

- L06 owns `packages/runtime/capabilities.ts` and the `data.*`/`file.read` handlers; L08 owns `packages/runtime/appsettings*` for `config.*`; L07 owns `packages/spec/` for the data-migration and deprecation fields.
- Core stays frozen ([ADR 0059](0059-core-freeze.md)): all changes are in packages, none in `src/renderer`, `src/a2ui`, `src/app`.
- Old direct calls stay until each lane's callers move; a test counts remaining direct storage calls and only goes down.

## Update 2026-12-27

`compute.run` and `compute.gpu` compute in place: the worker pool and the GPU port (`packages/capabilities/compute/pool.ts`, `gpu.ts`) are removed, since nothing ever passed a worker or a GPU in. Names, arguments and answers are unchanged.
