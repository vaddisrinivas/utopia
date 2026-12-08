---
title: Connectors
summary: Connect Notion, GitHub, Linear and other services once, and choose which apps may use them.
---

# Connectors

A connector lets apps and workflows reach another service: Notion, GitHub, a calendar, and more. You connect each account once. The sign-in stays on your device. An app never sees your token, and can only reach the service you connected.


![Settings → Connections](img/settings-connections.png)

## Connect an account

1. Settings → Connections. It lists every connector that your installed apps use, plus Workflows.
2. Tap the service.
3. Sign in or paste a token (see the table), then tap **Connect**.
4. Switch on the apps that may use it. Apps that listed it are switched on when you connect. Tap one to turn it off.

If a wrong token is entered, Utopia checks it with the service first and does not keep it. **Disconnect** removes it.

## Built-in connectors

| Connector | How you connect | Notes |
| --- | --- | --- |
| Notion | Paste an Internal integration secret | Asks the service through your relay on web and Mac app |
| GitHub | Paste a Personal access token | |
| Linear | **Sign in with Linear**, or paste a Personal API key | Sign-in needs the client id of your own Linear OAuth app. Settings shows the address to register |
| Google Tasks | **Sign in with Google** | Web only for now, and only in a build that has a Google client id |
| Google Calendar | **Sign in with Google** | Web only for now, and only in a build that has a Google client id |
| Google Books | Paste a Google API key | |
| n8n | Your n8n address and API key | Reaches the long tail of services through n8n |
| Webhook | Your webhook address only (Zapier, Make, Pipedream, n8n) | No sign-in |
| Drime | Paste an access token | Also used for [Storage](storage.md) |

Each form has a button that opens the page where you get the token.

## Per-app switches

Settings → Connections → the service lists each app that uses it, plus Workflows. A checkmark means that app can use your account. Turn it off and its calls fail with a message pointing here.

Settings → Privacy shows each app's recent calls to outside services, and a button to stop an app using an account.

## Send through my relay

Some services (Notion, Drime) refuse calls from a web page. On the web and in the Mac app, Settings → Connections shows **Send through my relay**. It is off by default and needs a sync relay set up first (Settings → Storage).

When it is on, those calls go through your relay, which passes them on to that service only.

What the relay sees: unlike sync, this is not end-to-end encrypted. The relay sees each call as it passes: your token, what you send and what comes back. It does not log or store them. Use it only with a relay you run, and keep that relay private.

Phones call these services directly and never use the relay.

## Use in workflows

A Workflows rule can end with a connector ("new note, then a Notion page"), or start from one ("a new GitHub issue assigned to you"). Notion, GitHub issues, Linear issues, Google Tasks, Google Calendar and n8n runs can be watched for new items. The service is asked at most every five minutes. See [Workflows](workflows.md).

A webhook rule starts when something posts to your device's address on your relay. See [Background Runs](background-runs.md) for when it is checked.

## More connectors

Apps can bring their own connector, and MCP servers work as connectors: see [MCP](mcp.md). The full list of fields is in the [connector reference](../reference/connectors.md).

## Limits

- Services that need a client secret (GitHub, Notion) have no sign-in button, only tokens.
- An answer over 1 MB, or a call over 15 seconds, fails.

## Where it works

| Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- |
| Yes | Yes, except Google Tasks and Calendar | Yes, except Google Tasks and Calendar | Yes, except Google Tasks and Calendar |
