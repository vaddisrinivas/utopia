# ADR 0011: MCP on the official SDK, both ways

- Status: Accepted
- Date: 2026-12-11 (from the commit history)

## Context

Utopia speaks MCP in two directions (since 2026-12-08): an app uses any MCP server as a connector, and Utopia offers its apps and registered actions to an outside agent as an MCP server. The first versions used our own client and server code.

## Decision

Use `@modelcontextprotocol/sdk`: the client runs through Utopia's own send/relay path (so the permission gate and the call log still apply), and the server runs over `node:http` (`packages/runner/mcp.ts`) behind a bearer gate. MCP servers you add are the connectors; the nine built-in connectors were removed (2026-12-09). Design: [MCP, both ways](../design/mcp.md).

## Why

- The protocol moves; the official SDK tracks it.
- Any MCP server becomes a source of ops for apps, Workflows and the Assistant without per-service code.

## Alternatives considered

- **Own JSON-RPC client**: what we had; more to maintain.
- **Per-service connectors**: one integration at a time, forever.

## Consequences

- A restored five-minute OAuth timeout keeps sign-in flows working.
- Browsers cannot call most MCP servers directly, so the web offers "Send through my relay" ([what works where](../guide/devices.md)).

[All decisions](index.md)
