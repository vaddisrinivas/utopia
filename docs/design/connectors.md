# Connectors: apps reaching other apps and outside services

Utopia already moves things between apps: `shares`/`uses` (read another app's list, with consent) and Workflows
(`packages/runner/flows.ts`: when an item lands in one app's list, add to another's, notify or speak). Connectors add the
outside world to both, the way n8n nodes do, while apps stay JSON: no app code ever runs, and no app ever sees a token.

## A connector is data

```json
{
  "id": "notion", "name": "Notion", "icon": "📝",
  "base": "https://api.notion.com/v1",
  "auth": { "type": "bearer", "label": "Internal integration secret", "help": "https://www.notion.so/my-integrations" },
  "headers": { "Notion-Version": "2022-06-28" },
  "browser": false,
  "ops": {
    "search": { "name": "Search pages", "method": "POST", "path": "/search", "body": { "query": "{query}" }, "pick": "results" }
  }
}
```

- `base`: https only (http only for localhost). `"base": "ask"` has the person type it when they connect (n8n, a webhook).
- `auth.type`: `none`, `bearer`, `header` (`name`: the header), `basic`, `query` (`name`: the parameter, for Google's API
  keys), `google` (`scopes`: Google's own sign-in on the web, as Drive uses), or `oauth` (sign-in only, see below).
- `auth.oauth`: the service's own sign-in, OAuth 2 with PKCE (S256) and no client secret:
  `{ "authorize": "https://…", "token": "https://…", "clientId": "…" | "ask", "scopes": […], "separator": ",", "params": {…} }`.
  With `auth.type: "oauth"` it is the only way in; on any other type it sits beside the pasted token (Linear: sign in, or
  paste a personal API key). `clientId: "ask"`: you make your own OAuth app at the service and enter its id in Settings,
  which shows the redirect address to register: this site's `/oauth` on the web, `utopia://oauth` on phones.
- An op fills `{arg}` placeholders from its arguments: in `path` (URL-encoded), `query` and `body`. A value that is only
  `"{arg}"` keeps the argument's type (a number, an object). `pick` is a dotted path into the answer. `type` (e.g. `"text/calendar"`) sends a body that is text as it is, with that content type, instead of as JSON: CalDAV takes .ics that way.
- `browser: false`: the service refuses browsers (CORS). Phones call it straight; the web build and the Mac app call it
  through your relay once you turn that on (below), else they say so.
- `watch: { "id": "<field>", "since": "<arg>" }` on an op that lists things: a Workflows rule can watch it for new items.
  `id` (a dotted path) names each item; `since`, if the service can filter, is the argument that gets the last check's time
  (ISO).
- `transport: "mcp"`: the connector is an **MCP server** (see `docs/design/mcp.md`), not a REST API. `base` is the server's
  single Streamable-HTTP endpoint, spoken by the official MCP SDK client over our own `send`; each op names an MCP `tool` instead of a `path` and calls it the same declarative way.

## Where connectors come from

1. **Brought by an app**: `utopia.connectors: [{ …its own connector… }]`, usable by that app only. Install shows each one and
   its host, as it shows `hosts`.
2. **Made from an OpenAPI spec**: `npx tsx scripts/connector.mts <spec.yaml> <id> <operationId>…` writes a connector
   from the operations named (Drime's is made from `packages/drime/openapi.yaml`).

None are built in: the table (`packages/runtime/builtins.ts`) is empty, so a name alone (`"notion"`) finds nothing. An MCP
server can stand in for a service.

n8n is how Utopia reaches the long tail: a Workflow calls an n8n webhook, and n8n's 400+ nodes do the rest. The address is a server of
yours that takes plain posts, made from the "Webhook" preset (`src/shell/sys/mcp-presets.json`); its answer is the step's result (ADR 0189).

## Using one

- **In an app**: `{"native": "connector", "args": {"use": "notion.search", "query": "${/q}"}, "into": "/found"}`
  (permission `web`, and the connector listed in `utopia.connectors`).
- **In Workflows**: a rule's `then` can be `connector:notion.addPage`; its `item` template fills the op's arguments from
  the new item. So "a new note → a Notion page", "a new task → a Linear issue", "a new expense → an n8n webhook".
  A rule can also start from a connector (`when: "connector"`) or a webhook: see Triggers from outside.

## Accounts and consent

- Settings → Connections lists every connector the installed apps use. You connect each once (a token, a key, or
  Google's sign-in); the credential stays on the device in `secrets.ts` (Keychain / Keystore / encrypted IndexedDB) under
  one secret, `conn`, and is never in a snapshot, a backup, the log, a URL (except `query` keys the service requires)
  or app data.
- **Sign in with X** (`auth.oauth`, `packages/runtime/oauth.ts`): `expo-auth-session` on every platform does the PKCE (S256) request,
  the state check and the code trade. Web: a popup on the service's page, back to the `/oauth` route (`src/app/oauth.tsx`),
  which calls `maybeCompleteAuthSession` and closes. Phones: the system's auth session, back through `utopia://oauth`. A sign-in nobody finishes fails after 5 minutes (`<name> sign-in failed: timed out`). The
  access token, refresh token and expiry go into `conn`. Before a call, an expired token
  (or one within a minute of it) is refreshed; a 401 refreshes once and retries; a 401 after that, a refused refresh or
  no refresh token says "Reconnect X in Settings → Connections". One refresh per refresh token at a time (Linear rotates them).
- Which services allow it without a secret (checked in their docs, 2026-12): **Linear** yes (PKCE makes `client_secret`
  optional for the code and for refresh), so a Linear connector can have an `oauth` block. **GitHub** no: its web flow needs the
  secret even with PKCE (only the device flow doesn't). **Notion** no: its token call is Basic auth with the secret. Both
  keep pasted tokens; a relay holding a secret would be the way, and isn't built.
- Each app (and Workflows) is switched on per connector there; until then its calls fail with a message saying where.
- A call goes only to the connector's `base` origin: a path can't leave it (no `//`, `..` or scheme), so an app can't
  send a token anywhere else. Answers over 1 MB or 15 s fail.

## Through your relay (`/fwd`)

Services with `browser: false` (Notion, Drime) refuse calls from a web page. On the web and the Mac app, Settings →
Connections → **Send through my relay** (per device, off by default; it uses the relay address already set for sync)
sends those calls through the relay instead: `callConnector(…, via)` posts the same request as JSON
(`{url, base, method, headers, body}`) to `<relay>/fwd`, and `scripts/relay.mts` sends it on and streams the answer back
with CORS. Phones and services that answer browsers never use it. The switch is offered only where the relay's
`/health` says `fwd: true`.

- **What the relay sees**: unlike sync, this is not end-to-end encrypted. The relay sees each call in transit: the token,
  what is sent and what comes back. It never logs or stores headers or bodies. Settings says so; use a relay you run.
- **Where it may go**: https only, under the `base` sent with the call (no `..`, no other origin), and either a built-in
  connector's origin or a public host name (no IP literal in any form, checked with `ipaddr.js`; no `localhost`, `.local`, `.internal`, `.lan`, no dotless
  name), so the relay is no way into its own network. For a host that is not built in, the relay resolves the name (every address) and
  refuses it if any is private, loopback, link-local (cloud metadata too), CGNAT, ULA, multicast, unspecified or reserved; it then connects only to an
  address it checked, so DNS rebinding can't swap it. No redirects are followed. `RELAY_FWD` defaults to `builtin`, which keeps it to built-in
  connectors' services; there are none, so **by default the relay refuses every call**. Set `RELAY_FWD=on` to allow a connector's own base
  (public addresses only); `RELAY_FWD=off` turns forwarding off.
  Anyone who knows the relay's address can use `/fwd` as an https forwarder: keep the relay private (e.g. on Tailscale).
- **Caps**: as a direct call: 15 s, answers over 1 MB are cut off (the device's call fails); requests up to 2 MB.
  The relay's own refusals come back with an `x-relay-error` header: "Your relay refused it: …".

## Triggers from outside

A Workflows rule can start from outside Utopia as well as from a save (`packages/runner/flows.ts`, through `addWhen`):

- **`when: "connector"`**, `use: "<account>/<op>"` (an op with `watch`), `args: {…}` (its arguments, e.g. a Notion
  `database`). Checked with the other outside triggers (at start, back in the foreground, each minute, after a sync, and
  in a background run once there is one), but the service is asked at most every 5 minutes per rule. The first check only
  notes what is there; after that each item whose id wasn't seen fires the rule once (20 at most per check). The rule
  remembers the last 200 ids it saw, per device in `utopia:flowWhen`; editing the rule starts again. A failed check
  changes nothing and goes to the log. Templates get the item's plain fields, plus `{title}`, `{url}` (taken from
  `summary`, `name`, Notion's title property, `html_url`, `htmlLink`… where the service names them otherwise) and `{json}`.
- **`when: "webhook"`**: fires once for each JSON posted to this device's address since the last check, from its first
  check on. `field` and `is` (optional) keep only posts whose field is that value (or has the field at all).
- Rules sync between your devices but what they saw doesn't: a connector rule fires on each device that runs it. A
  webhook address belongs to one device, so a webhook rule fires only where its address is.

## Incoming webhooks (`/hook/<id>`)

`packages/runner/webhooks.ts` and `packages/net/hookbox.ts`. The Workflows editor's **A webhook arrives** shows the address,
`<relay>/hook/<id>`, with a copy button (none without a sync relay).

- The id is an X25519 public key; its private key and a random drain key stay on the device (secret `hook`). The first
  time the address is shown the device registers it (`PUT`, sending only the drain key's SHA-256).
- A service `POST`s up to 16 KB to the address. The relay seals it to the id at once (a fresh X25519 key, HKDF-SHA256,
  AES-GCM) and queues only the sealed copy, at most 50 per address, each kept at most 3 days. Past that: 413 or 429.
- **What the relay sees**: what is posted, in transit, as it arrives (the service sends it plain); it stores only the
  sealed copy, which only the device can open. Anyone with the address can post to it; nobody else can read or empty it.
- The device drains with `GET ?keep=1` and the drain key (header `x-hook-key`) on each check (so on open, each minute while
  open, after a sync). The relay hands over the queue, with when each post arrived, and keeps it until the device
  `DELETE`s those ids (SHA-256 of the sealed item), which it does once the runs are recorded. `utopia:hookSeen` holds what
  was taken in, so a post is never run twice; one cut off mid-run is reported as such and not run again. A device without
  `keep=1` empties the queue as before, and a relay without it answers as before (a lost answer there loses the posts).
  A post that isn't JSON arrives as `{text}`. An address the relay doesn't know (a new relay) is registered again on the
  next drain. Posts that no rule takes are cleared; nothing is drained while there is no webhook rule.
- A signed post's `ts` is checked against the arrival time (5 minutes), and never more than 3 days back; signatures taken
  are kept on the device that long (`utopia:hookSigs`).

## Not yet

- Background runs (the triggers above are checked while Utopia is open, and on open).
- Importing n8n's own node descriptions. (MCP servers as connectors: done — `transport: "mcp"`, `docs/design/mcp.md`.)
- OAuth for services that need a client secret (GitHub, Notion), and GitHub's device flow.
