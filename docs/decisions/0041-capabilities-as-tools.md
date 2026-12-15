# ADR 0041: Capabilities are MCP-style tools, run by one action engine

- Status: Accepted (owner delegated, 2026-12-14)
- Date: 2026-12-14

## Context

Utopia has four ways to "do a thing": a button's ops, a Workflows step, an AI tool call and an outside MCP call. `packages/runtime/capabilities.ts` has typed, gated capabilities but only for plugins; `action.mcp-tool` lists `<app>.<action>` with an input schema only; consent is per app and per permission ([ADR 0021](0021-apps-stay-data-only.md), [0025](0025-capability-manifests.md), [0036](0036-thin-shell.md)). Nothing says what a capability returns, what it changes, or who may call it on whose behalf.

## Decision

- **One descriptor, `capability.descriptor`:** the MCP `Tool` (name, title, description, `inputSchema`) plus `outputSchema`, `perm` (the permission it needs, or none), `effects` (`read`, `write`, `network`, `device`, `spend`) and MCP's `annotations` (read-only, destructive, idempotent, open-world). It extends `action.mcp-tool`; it does not copy it.
- **Name = `<owner>.<name>`**, where the owner is an app id or a system part (`embed`, `camera`). An app's declared actions are capabilities with the same name, so the app-to-app call is the same call: an app lists the capabilities it uses (`utopia.uses`, which exists), the shell checks them like permissions.
- **One action engine** `run({ cap, args, caller })`. Buttons, Workflows, AI tools, the MCP server, run links and other apps all call it. It validates `args` against `inputSchema`, checks the policy, the permission and the caller's consent, runs, validates the result against `outputSchema`, and logs it ([ADR 0047](0047-capability-tokens-and-egress.md)).
- **Consent is per caller and capability,** not only per app: `caller = { kind: app | flow | ai | mcp | link | guest | job, id }`. A grant to "app A uses B.post" is not a grant to the AI or to a link. `destructive` and `spend` effects always ask once per caller; the answer is kept and shown in Settings.
- **Declared first, implemented as needed.** Today `capabilities.ts` becomes the registry behind this descriptor; no op changes in this ADR.

## Why

MCP is the standard AI clients, the runner ([action.mcp-tool](../contracts/action.mcp-tool.md)) and outside tools already speak. One engine means one place for consent, limits and logging, and any app is automatically callable by AI and by other apps with no new code.

## Standard and library considered

MCP tools (2025-06-18: `inputSchema`, `outputSchema`, `annotations`), JSON Schema 2020-12, OpenAPI operations, Android App Functions / App Intents. Library: `zod` (already the source of every contract) generates the JSON Schema; the MCP SDK stays in the runner only.

## Why no better way

OpenAPI describes servers, not on-device calls with consent. App Intents and App Functions are per-OS and cannot be shipped as data. MCP already names the fields we need and already has a client ecosystem; the only additions (`perm`, `effects`) are the parts MCP leaves to hosts.

## Alternatives considered

- Keep four call paths: four consent models and four logs; rejected by rule 5 of AGENTS.md.
- Per-app grants only: an app the person trusts would let any AI call act through it.

## Consequences

`action.mcp-tool` stays as the wire entry; `capability.descriptor` extends it. `capabilities.ts`, the runner's `mcp.ts` and the Workflows step picker converge on the registry later. Consent storage moves from `perms.ts` grants to (caller, capability) pairs; old grants read as `kind: app`.
