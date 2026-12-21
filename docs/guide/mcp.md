---
title: MCP
summary: Use an MCP server as a connector, and let an outside agent reach your apps.
---

# MCP

MCP is a standard way for AI assistants to talk to tools. Utopia supports it in two directions. An app can use an MCP server as a connector. And Utopia can offer your apps to an outside agent, such as Claude. This page is technical. You only need it if you already use MCP.

## Add your own MCP servers

Add as many as you like. Each works like any other [connector](connectors.md).

1. Settings → Connections → **Add MCP server**.
2. Tap a preset, or fill in a name and the server's address.
3. Pick how it takes your key: **None or sign-in**, **Bearer token**, or a named **Header**. Add more headers if the server needs them.
4. Tap **Add server**, then tap the server in the list, paste its key and tap **Connect**.
5. Switch on Workflows, the Assistant, and any app that may use it.

On Connect, Utopia asks the server for its tools. Each tool becomes an op that Workflows, the Assistant and apps can call. No setup per tool. **Reload tools** asks again after the server changes. The Assistant asks you before it runs a tool the server does not mark as read-only.

If the server wants you to sign in (OAuth), Connect shows **Sign in with** the server. Utopia registers itself with the server and signs in. No client id or secret needed.

**Edit** changes a server, **Remove** deletes it and its key. Your servers and keys go to your other devices, sealed with your sync code.

### Presets

| Preset | Address | Key |
| --- | --- | --- |
| Composio | Your server's address from Composio › MCP | The address is the key: keep it private |
| Pipedream | Your server's address from mcp.pipedream.com | Sign in if it asks |
| Nango | `https://api.nango.dev/mcp` | Your Nango secret key, plus the `connection-id` and `provider-config-key` headers |
| MCP on my tailnet | `https://<machine>.<tailnet>.ts.net/mcp` | Your server's token |

For a server on your tailnet, run `tailscale serve` on its machine for an https `*.ts.net` address. Only your own devices reach it. On the web, the server must allow this site (CORS), or turn on **Send through my relay** if your relay is on the tailnet too.

## Use an MCP server in an app

An app can also bring an MCP server, or list one of yours by its key (`mcp-<name>`). You connect it once and switch it on per app. An op calls one tool on the server. The token never reaches the app.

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

- Only the Streamable HTTP kind. Sessions work: Utopia starts one and starts again when the server forgets it. Old SSE-only servers do not.
- Only tools. Not resources or prompts.
- Most MCP servers refuse browsers. On the web and in the Mac app, turn on **Send through my relay** (Settings → Connections → **More**). Your relay then sees the call, the token included. See [Connectors](connectors.md).
- Sign-in needs a server that lets apps register themselves. Otherwise paste a token.

## Let an agent use your apps

Utopia ships a small MCP server, `packages/ai/mcp.ts`. It offers an outside agent:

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

### A2A

The same tools are also offered as an A2A (Agent2Agent) agent card and `message/send` call (`packages/ai/a2a.ts`, ADR 0102). It uses the MCP server's consent, grants and budget, so it cannot reach more. Like the MCP server it is not started by the runner yet; no streaming or task lookup.

## Where it works

| Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- |
| Yes: MCP connectors, through your relay | Yes: MCP connectors, through your relay | Yes: MCP connectors, called directly | Yes: MCP connectors, called directly |

Utopia as an MCP server runs only on a computer you leave on (the runner), not on any phone or browser, and is not wired up yet.

## Versions

The tools Utopia offers over MCP carry a semver, reported as the server's `version` in `initialize` (`MCP_SCHEMA_VERSION` in `packages/ai/mcp.ts`). A new tool or optional argument is a minor bump; removing or retyping one is a major bump. `test/mcp.test.ts` snapshots the fixed tools' schemas, so changing one without updating the snapshot (and the version) fails CI.
