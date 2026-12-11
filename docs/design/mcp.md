# MCP, both ways

Utopia speaks [MCP](https://modelcontextprotocol.io) in both directions, built on what connectors (`docs/design/connectors.md`)
and the registry (`src/utopia/registry.ts`) already give:

1. **Out** — an app uses any MCP server as a connector, calling its tools the same declarative op way.
2. **In** — Utopia offers its apps, their data, and their registered actions to an outside agent (e.g. Claude) as an MCP server.

Both stay thin and data-only: no app code runs, no app sees a token, and nothing is offered or run without the owner's consent.

## The transport we use

MCP's **Streamable HTTP**: JSON-RPC 2.0 messages POSTed to one endpoint URL; a reply is either `application/json` or a
`text/event-stream` (SSE) carrying one `data:` line. The first call to a server (per endpoint and token) sends `initialize` and
`notifications/initialized`; the `Mcp-Session-Id` and negotiated `MCP-Protocol-Version` it gets back ride every later message,
in memory only. A 404 on a session means it expired: one new `initialize`, then the call again. A server that sends no session
id, or refuses `initialize`, is called statelessly. Each message is still one request, so it rides the relay `/fwd` (below),
which passes `Mcp-Session-Id` and `WWW-Authenticate` back.

Your own servers (Settings → Connections → **Add MCP server**) are connectors kept in the `utopia:mcpServers` setting (it
travels in the vault), keyed `mcp-<name>`; their token is in `conn` like any account. On Connect, `tools/list` becomes their ops
(`mcpOps`: one per tool, with its description, input schema and read-only hint), so apps (listing the key), Workflows and the
assistant (`agent.ts`, a tool per op; one not marked read-only waits for a tap) use them with no hand-written op. A 401 with
`WWW-Authenticate` starts MCP authorization (`mcpOAuth`): protected-resource metadata → authorization-server metadata →
dynamic client registration of a public client → the usual PKCE sign-in.

## Out: an MCP server as a connector

A connector gains `transport: "mcp"` (`src/utopia/connector.ts`). `base` is the server's Streamable-HTTP endpoint; each op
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

`packages/runner/mcp.ts` is a small MCP server that offers this device to an outside agent. It maps the registry to MCP:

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
  server answers `401` to everything. Keep the token private.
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
   curl -s https://<host>/mcp -H 'authorization: Bearer <token>' -H 'content-type: application/json' \
     -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}'
   # then {"jsonrpc":"2.0","id":2,"method":"tools/list"}
   # then {"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"list_apps"}}
   ```
4. `tools/list` shows `list_apps`, `read_app` and a `<app>.<action>` tool per exposed action; `tools/call` reads or runs them.
   Only opted-in apps are visible, and every call needs the token.

## Tests

`test/mcp.test.ts` — both directions against a fake MCP server over a fake `fetch`: the connector side (tools/call, SSE, pick,
tool/RPC errors, tools/list, validation, and a call forwarded through the real relay) and the server side (`initialize`,
`tools/list`, consented reads and action runs, method/notification handling, and the HTTP token gate).

## Not yet

- Servers that stream multiple messages per call, or need the GET stream (server→client requests).
- MCP `resources` and `prompts` (only `tools` so far), and server→client notifications.
- Wiring `packages/runner/mcp.ts`'s deps to the live registry inside `scripts/runner.mts` (an after-landing step, like N7's push wiring):
  it needs the app's headless build so `src/utopia/device.ts`/`registry.ts` resolve under Node.
