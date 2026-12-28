# ADR 0102: Utopia speaks A2A (Agent2Agent) as a server, over the MCP server's tools

- Status: Proposed (golden-alpha lane R27A; owner away)
- Date: 2026-12-20

## Context

`packages/ai/mcp.ts` offers apps, data and actions to an outside agent with grants, a daily budget, audit, an owner tap for risky steps and an undo version (ADR 0041, docs/guide/mcp.md). A2A is the open JSON-RPC protocol (Agent Card plus `message/send`) other agent frameworks use to call each other.

## Options

1. A second tool layer for A2A.
2. A transport-free adapter over the same `makeMcpServer`: skills = tools; `message/send` runs one tool.
3. Skip A2A.

## Decision

Option 2: `packages/ai/a2a.ts` (`agentCard`, `a2aHandle`), ~25 LOC. Consent, grants, budget and audit are the MCP server's, so A2A cannot widen access. A tool error is a failed task; a malformed call is a JSON-RPC error.

## Consequences

- Not done: streaming, push notifications, `tasks/get`, multi-turn tasks, HTTP wiring (serving `/.well-known/agent-card.json` and POST in `packages/runner/mcpHttp`): a follow-up once the owner wants it exposed.
- Spec version string is 0.3.0 and unverified against the live spec: re-check before exposing.
- Backward compatible: additive file.

## Update 2026-12-27

`packages/ai/a2a.ts` is removed: nothing ever served it, so no agent could reach it. The option stands; `git log -- packages/ai/a2a.ts` has the adapter if the owner wants it exposed.
