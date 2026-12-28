---
title: Workflows with n8n
summary: Send an item from a workflow to n8n, Zapier, Make or your own web address, and use what comes back.
---

# Workflows with n8n

Utopia's own [workflows](workflows.md) are for short rules on this device. For a long one, with branches over many services, let a workflow hand the item to a tool made for that, such as n8n. Zapier, Make or a script of yours work the same way: anything that takes a JSON post.

Nothing is sent until you add an address **and** make a workflow that uses it.

## 1. In n8n

1. Start a workflow with a **Webhook** node: method **POST**, path for example `utopia`.
2. To send something back, set **Respond** to **When Last Node Finishes**. Or set it to **Using 'Respond to Webhook' Node** and add that node, answering JSON; without that setting the node isn't used.
3. **Publish** the workflow and copy its **production** address, for example `https://n8n.example.com/webhook/utopia`.

## 2. In Utopia

1. Open **Settings → Connections** and tap **Add MCP server**, then **Webhook** in the row on top.
2. Put in the address **without its last part**: `https://n8n.example.com/webhook`. One entry then serves all your n8n workflows. It must start with `https://`; only an n8n on this same computer may use `http://localhost`. For one on another machine at home, see [below](#n8n-on-another-machine-at-home).
3. If your webhook asks for a header (n8n: **Header Auth**), choose the header and give its name here.
4. Tap **Save**, open the new entry, and tap **Connect**.

Only Workflows may use it. Apps and the Assistant aren't offered it.

### n8n on another machine at home

Its plain `http://192.168.…` address is refused: the item would cross your network readable by others. It needs `https://`. One way that opens nothing to the internet is [Tailscale](https://tailscale.com/kb/1312/serve), on that machine and on the device that runs the workflow:

1. Turn on HTTPS certificates for your tailnet, and run `tailscale serve --bg 5678` on the machine with n8n.
2. Use `https://<machine>.<tailnet>.ts.net/webhook` as the address in Utopia. Only your own Tailscale devices reach it. (`tailscale funnel` would make it public; don't use that here.)

A reverse proxy with a certificate works too: see [n8n's own guide](https://docs.n8n.io/hosting/securing/set-up-ssl/).

## 3. The workflow

Paste this in the Workflows app, under **Workflows as YAML**. Change the list and the fields, then tap **Apply**.

```yaml
alias: New task goes to n8n
id: task-to-n8n
triggers:
  - trigger: state
    entity_id: tasks/tasks
    event: added
actions:
  - action: connector
    target: mcp-webhook/send     # mcp- and the name you gave the address
    data:
      hook: utopia               # the last part of the address
      event: task.added
      id: "{id}"
      title: "{title}"
  - action: notify
    data: { message: "n8n says: {steps.1.json}" }
```

Tap **Test** beside the workflow in **Settings → Your data** to read what it would send, and to which address, without sending it.

## What is sent

Only the fields you list under `data`, filled in from the item, as JSON. `hook` is required and picks the address. The others are `event`, `id`, `title`, `text`, `url`, `date` and `data` (anything else you want to add); one you leave out isn't sent. Any other name is left out too.

Each value is text. `data` too: a mapping under it arrives as `[object Object]`, so write `data: "{note}"`, not a list of names.

Before you approve a workflow somebody gave you, read what it says in **Settings → Your data**. **Sends to** comes first: the host, the `hook` and what each field is filled with. **Where** gives the names it fills in on the way. Then come where it starts from and every other step it can take. Long values are cut, and the line says how much is left out. A blank or a letter that only looks like another is spelled out in the `hook` (`\u0020`). With Make the `hook` alone decides whose scenario gets the item.

**A workflow that touches a locked app sends nothing**, also while the app is open. That holds when it starts from a locked app, uses one in any step, or uses an app that reads or hears a locked app's lists. Entries you locked one by one, in an app that isn't locked, don't start a workflow, and one you lock while a workflow waits isn't sent. It stops with a message instead. The lock follows the app, not the item: a copy that you, an app or another workflow put in an app without a lock can be sent.

**A redirect is not followed.** If the address answers that the item should go elsewhere, the run fails and says so. Put the final address in Settings → Connections.

Settings → Privacy lists each send: when, to which address and whether it worked, never what was in it. If whoever manages your device limits the addresses it may reach, that holds here too.

## What comes back

The answer is the result of that step. If n8n answers `{ "price": 42 }`, a later step reads `{steps.1.price}`. All of it is `{steps.1.json}`. An answer that is text, or a list, is `{steps.1.text}`. An answer must come within 15 seconds and be under 64 KB. After a longer wait the run fails, though n8n may have done the work; a post is not sent twice.

### Work that takes longer

Let n8n answer at once, and post the result later to **this device's own address**. That needs a [relay you run](storage.md); Utopia opens no port and no tunnel.

1. In the Workflows app, make a workflow that starts when **A webhook arrives** and copy the address.
2. In **Settings → Connections**, open the webhook entry and tap **Copy token**. This is the secret your posts are signed with. Keep it private.
3. In n8n, build the result as JSON, for example `{"kind":"invoice","title":"Done"}`. Put the token in a **Crypto** credential, as its **Hmac Secret**. With a **Crypto** node (action **Hmac**, type SHA256, encoding HEX) that uses it, sign the time in milliseconds, a dot, and that JSON exactly as text: `1767000000000.{"kind":"invoice","title":"Done"}`.
4. Post the same fields in the same order, with `ts` (that time, as a number) and `sig` (the signature) added.

A post with a wrong or missing signature is dropped. See [Webhook](workflows.md#webhook) for the rest of the rules.

## Where it works

| Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- |
| Yes, if the service answers browsers (n8n: **Allowed Origins**) | Yes, if the service answers browsers | Yes | Yes |

A workflow runs on one device, while Utopia is open or when the system wakes it: see [Background runs](background-runs.md).
