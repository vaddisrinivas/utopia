# MCP, both ways

Utopia speaks [MCP](https://modelcontextprotocol.io) in both directions, built on what connectors (`docs/design/connectors.md`)
and the registry (`packages/runtime/registry.ts`) already give:

1. **Out** — an app uses any MCP server as a connector, calling its tools the same declarative op way.
2. **In** — Utopia offers its apps, their data, and their registered actions to an outside agent (e.g. Claude) as an MCP server.

Both stay thin and data-only: no app code runs, no app sees a token, and nothing is offered or run without the owner's consent.

## The transport we use

MCP's **Streamable HTTP**, spoken by the official `@modelcontextprotocol/sdk`: its `Client` with `StreamableHTTPClientTransport` for your servers, and its `Server` with `StreamableHTTPServerTransport` for ours. Both load on demand.

**Client** (`packages/runtime/connector.ts`, `mcpWire`). The transport is given our `fetch`, so every message still goes through the connector's `send`: 15 s and 1 MB caps, the SSRF base check, the relay `/fwd` for servers that refuse browsers, retry. A reply that comes as `text/event-stream` is folded into one JSON reply first, so the SDK needs no streaming body (Hermes has none). GET and DELETE are answered 405 locally: each message is one request. On phones, `web-streams-polyfill` supplies `TransformStream` before the SDK loads. The SDK does `initialize` and keeps `Mcp-Session-Id` and `MCP-Protocol-Version` (in memory only). The protocol version is the SDK's latest; servers negotiate down. We kept the old behaviour on top:

- A 404 on a session means it expired: one new `initialize`, then the call again.
- A server that refuses or garbles `initialize` is called statelessly (a preset session id makes the SDK skip it).
- A refused `initialized` notification is ignored. A 401 error carries `WWW-Authenticate`. A JSON-RPC error becomes `<name> said <msg>`.
- Results use the SDK's loose schema, so a tool list with junk entries, or a result with no `content`, still works. A tool's `outputSchema` is not checked.

The relay `/fwd` passes `Mcp-Session-Id` and `WWW-Authenticate` back.

Your own servers (Settings → Connections → **Add MCP server**) are connectors kept in the `utopia:mcpServers` setting (it
travels in the vault), keyed `mcp-<name>`; their token is in `conn` like any account. On Connect, `tools/list` becomes their ops
(`mcpOps`: one per tool, with its description, input schema and read-only hint), so apps (listing the key), Workflows and the
assistant (`agent.ts`, a tool per op; one not marked read-only waits for a tap) use them with no hand-written op. A 401 with
`WWW-Authenticate` starts MCP authorization (`mcpOAuth`): protected-resource metadata → authorization-server metadata →
dynamic client registration of a public client → the usual PKCE sign-in.

## Out: an MCP server as a connector

A connector gains `transport: "mcp"` (`packages/runtime/connector.ts`). `base` is the server's Streamable-HTTP endpoint; each op
names a `tool` instead of a `path`:

```json
{
  "id": "docs-mcp", "name": "Docs MCP", "transport": "mcp",
  "base": "https://mcp.example.com/mcp",
  "auth": { "type": "bearer" },
  "ops": {
    "search": { "tool": "search_docs", "body": { "query": "{q}" }, "pick": "structuredContent.hits" }
  }
}
```

- An op → one `tools/call`. The tool is `op.tool` (else `op.name`, else the op key). Its arguments are `op.body` filled from
  the call's `{arg}`s (same `{arg}` rules as REST), or the call's arguments as-is when there's no `body`.
- The result: `op.pick` (a dotted path) into the raw tool result if given; otherwise the result's `structuredContent`, else its
  text content parsed as JSON (or the plain text), else its `content` array. A tool result with `isError` throws its text.
- `auth` is as for any connector (bearer is usual; `header` and `basic` also work; `query`/`google` don't suit MCP). The token
  never reaches the app — the host signs the call, exactly as for REST connectors.
- `mcpTools(def, cred)` lists the server's tools (`tools/list`) so an app or the picker can show what a server offers.
- Everything else is unchanged: it's listed in `utopia.connectors`, connected once in Settings → Connections, allowed per app,
  used from an app (`{"native": "connector", "args": {"use": "docs-mcp.search", …}}`) or Workflows, and `watch` still works.
- `browser: false` MCP servers (most, for CORS) go **through your relay** like any such connector: the one JSON-RPC request is
  forwarded by `/fwd`. The relay check (`fwdRefusal`) now allows a url that is exactly the `base` (an MCP endpoint), as well as
  one under it (a REST path).

## In: Utopia as an MCP server

`packages/runner/mcp.ts` (the tools only; no JSON-RPC, so phones can run it in-app) and `packages/runner/mcpHttp.ts` (the SDK `Server` and `StreamableHTTPServerTransport`, stateless with JSON replies, behind a `node:http` listener: bearer check, 405 for non-POST, 413 over 1 MB, 400 on bad JSON, CORS) make a small MCP server that offers this device to an outside agent. It maps the registry to MCP:

- **`list_apps`** — the apps this Utopia offers, each with its actions and their argument names/types (read of app lists).
- **`read_app` `{ app }`** — one app's data (its lists).
- **`<app>.<action>`** — one tool per registered action, its `inputSchema` built from the action's typed args. A call shapes the
  input with `registry.validate` and runs it through the same headless path a link uses (`runHeadless`); the tool's text is the
  run's result.

It is **data-only and keyless**: the app list, an app's data, and the run path come in as injected deps, so the server never
touches the device store or any secret. The runner (`packages/runner/README.md`) wires those deps to the live registry and hosts it.

### Consent, like a connector

Off by default, opened per app, and token-gated — the same shape as a connector that does nothing until you connect and allow it:

- A **bearer token** the owner sets; every request must carry `Authorization: Bearer <token>`. With no token configured, the
  server answers `401` to everything. Keep the token private. The SDK transport also needs `Accept: application/json, text/event-stream`, as spec-conformant clients send; a request without both gets 406.
- An **allowlist of apps** (`allowed(app)`). Only opted-in apps appear in `list_apps`/`tools/list`, are readable, or are runnable;
  anything else is refused.
- Keep the endpoint private regardless (behind Tailscale, or your relay), as with the relay's other routes.

### Why the runner, not the relay

The relay (`scripts/relay.mts`) stores only ciphertext and holds no keys, so it **cannot** read app lists or run actions — the
registry lives where the apps do. So the MCP server runs in the always-on runner (which has the device context), not in the
relay. The relay can still sit in front of it as a plain reverse proxy, but it adds nothing and sees the traffic, so Tailscale is
the better front.

## How an outside agent (e.g. Claude) connects

1. The owner runs the runner with the MCP server mounted, sets an **MCP token**, and opts in the apps to expose.
2. Reach the endpoint (over Tailscale, or the owner's relay/proxy). It speaks MCP Streamable HTTP at one URL.
3. Add it as a remote MCP server with an `Authorization: Bearer <token>` header. A quick manual check:
   ```sh
   curl -s https://<host>/mcp -H 'authorization: Bearer <token>' -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
     -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"0"}}}'
   # then {"jsonrpc":"2.0","id":2,"method":"tools/list"}
   # then {"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"list_apps"}}
   ```
4. `tools/list` shows `list_apps`, `read_app` and a `<app>.<action>` tool per exposed action; `tools/call` reads or runs them.
   Only opted-in apps are visible, and every call needs the token.

## Tests

`test/mcp.test.ts` — both directions against a fake MCP server over a fake `fetch`: the connector side (tools/call, SSE, pick,
tool/RPC errors, tools/list, validation, and a call forwarded through the real relay) and the server side (`initialize`,
`tools/list`, consented reads and action runs, and over HTTP the token gate and a real SDK client that initializes, lists and calls).

## Not yet

- Servers that stream multiple messages per call, or need the GET stream (server→client requests): the client answers GET 405.
- MCP `resources` and `prompts` (only `tools` so far), and server→client notifications.
- Wiring `packages/runner/mcp.ts`'s deps to the live registry inside `scripts/runner.mts` (an after-landing step, like N7's push wiring):
  it needs the app's headless build so `packages/device/device.ts`/`registry.ts` resolve under Node.
