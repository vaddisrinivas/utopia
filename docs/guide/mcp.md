---
title: MCP
summary: Use an MCP server as a connector, and let an outside agent reach your apps.
---

# MCP

MCP is a standard way for AI assistants to talk to tools. Utopia supports it in two directions. An app can use an MCP server as a connector. And Utopia can offer your apps to an outside agent, such as Claude. This page is technical. You only need it if you already use MCP.

## Use an MCP server in an app

An MCP server works like any other [connector](connectors.md). An app lists it, you connect it once, and you switch it on per app.

1. Install an app that lists an MCP server. There is no button to add a server by hand yet: the app brings it.
2. Settings → Connections → the server. Paste its token, then tap **Connect**.
3. Switch on the apps that may use it.

An op in the app calls one tool on the server. The token never reaches the app.

An MCP connector looks like this:

```json
{
  "id": "docs-mcp", "name": "Docs MCP", "transport": "mcp",
  "base": "https://mcp.example.com/mcp",
  "auth": { "type": "bearer" },
  "ops": {
    "search": { "tool": "search_docs", "body": { "query": "{q}" } }
  }
}
```

### Limits

- Only the Streamable HTTP kind, called statelessly: one request per call, no session handshake. A server that requires a session will not work.
- Only tools. Not resources or prompts.
- Most MCP servers refuse browsers. On the web and in the Mac app, turn on **Send through my relay** (Settings → Connections). Your relay then sees the call, the token included. See [Connectors](connectors.md).

## Let an agent use your apps

Utopia ships a small MCP server, `runner/mcp.ts`. It offers an outside agent:

- **list_apps**: the apps you allowed, with their actions.
- **read_app**: one app's data.
- **One tool per action**: runs the action like an [action link](action-links.md) does, with the same checks.

It is off unless you set it up:

- **A token.** Every request must carry it. With no token, the server answers 401 to everything.
- **An allowlist.** Only apps you opt in are visible. Everything else is refused.
- **Keep it private.** Put it behind Tailscale or similar.

The server lives in the [always-on runner](runner.md), not in the relay. The relay holds only ciphertext and cannot read your apps.

### Not finished

The server is written and tested, but the runner does not start it yet. The repo's design note lists connecting it to the runner as a later step. Until then there is no switch for this in Utopia's settings. Do not rely on it.

## Where it works

| Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- |
| Yes: MCP connectors, through your relay | Yes: MCP connectors, through your relay | Yes: MCP connectors, called directly | Yes: MCP connectors, called directly |

Utopia as an MCP server runs only on a computer you leave on (the runner), not on any phone or browser, and is not wired up yet.
