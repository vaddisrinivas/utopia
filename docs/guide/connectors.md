---
title: Connectors
summary: Add MCP servers once, and choose which apps, Workflows and the Assistant may use them.
---

# Connectors

A connector lets apps, workflows and the Assistant reach another service. Connectors are MCP servers you add (Composio, Pipedream, Nango or your own reach Notion, GitHub, Google and many more), plus any an app brings. You connect each account once. The sign-in stays on your device. An app never sees your token, and can only reach the service you connected.


![Settings → Connections](img/settings-connections.png)

## Connect an account

1. Settings → Connections. It lists your MCP servers and any connector your installed apps bring.
2. No server yet? Tap **Add MCP server** (see [MCP](mcp.md)).
3. Tap the server, sign in or paste its key, then tap **Connect**.
4. Switch on the apps, Workflows and the Assistant that may use it. Apps that listed it are switched on when you connect. Tap one to turn it off.

**Disconnect** removes the key. There are no built-in connectors: an MCP server stands in for each service.

## Per-app switches

Settings → Connections → the service lists each app that uses it, plus Workflows. A checkmark means that app can use your account. Turn it off and its calls fail with a message pointing here.

Settings → Privacy shows each app's recent calls to outside services, and a button to stop an app using an account.

## Send through my relay

Most MCP servers refuse calls from a web page. On the web and in the Mac app, Settings → Connections → **More** has **Send through my relay**. It is off by default and needs a sync relay set up first (Settings → Storage).

When it is on, those calls go through your relay, which passes them on to that service only. The switch is there only if your relay passes calls on: its owner has to start it with `RELAY_FWD=on`.

What the relay sees: unlike sync, this is not end-to-end encrypted. The relay sees each call as it passes: your token, what you send and what comes back. It does not log or store them. Use it only with a relay you run, and keep that relay private.

Phones call these services directly and never use the relay.

## Use in workflows

A Workflows rule can end with any tool of a connected MCP server ("new note, then a Notion page" through a Notion tool). A rule can start from a connector only if its op says what to watch, which an app's own connector can; MCP tools can't be watched yet. See [Workflows](workflows.md).

To send items to n8n, Zapier, Make or your own web address, add the **Webhook** preset: see [Workflows with n8n](n8n.md).

A webhook rule starts when something posts to your device's address on your relay. See [Background Runs](background-runs.md) for when it is checked.

## More connectors

Apps can bring their own connector. You can add any number of MCP servers by hand (**Add MCP server**, with presets for Composio, Pipedream, Nango and your tailnet): see [MCP](mcp.md). The full list of fields is in the [connector reference](../reference/connectors.md).

## Services that need more

A connector can describe the awkward parts too, all as data: `sign` (an HMAC header, or AWS Signature V4, so S3 and AWS work), `retry` (a 429 or 5xx tried again, waiting what Retry-After says), `page` on an op (follow cursor, next-link or page-number pages, up to `max`), `map` (reshape the answer with the same `@path` and `@call` values apps use), `form` and a file as the body (uploads), and `as: "bytes"` (downloads). `stream` (live Server-Sent Events or WebSocket) is accepted, but nothing in Utopia opens one yet. See the [connector reference](../reference/connectors.md). The same ops make [any HTTP storage](storage.md#any-storage-s3-your-own-server).

## Limits

- Sign-in needs a server that lets apps register themselves; otherwise paste a token.
- An answer over 1 MB (a downloaded file: 25 MB), or a service that sends nothing for 15 seconds (an MCP server: 60), fails. Files and WebSockets don't go through your relay, and a WebSocket can't send headers: put its key in the query.

## Where it works

| Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- |
| Yes, through your relay for most servers | Yes, through your relay for most servers | Yes | Yes |
