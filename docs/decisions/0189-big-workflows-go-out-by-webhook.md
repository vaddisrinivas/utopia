# ADR 0189: small rules stay built in, big ones go out by webhook

- Status: Accepted (the owner asked for this on 27 December 2026; the details were delegated)
- Date: 2026-12-27
- Related: ADR 0046 (portable jobs), 0065 and 0069 (durable jobs), 0068 (connector packages)

## Context

Workflows can already do a lot, and people ask for more. Tools such as n8n do long flows over many services better than this engine should.

Most of the link existed. Sending: a rule's step can call a connector. Taking in: a post to the device's address on your own relay starts a rule. Three things were missing. No connector for a plain web address ships (the table of built-in ones is empty on purpose), so a person could not enter one. A connector's answer was thrown away, though the guide said every step's result is `{steps.N}`. And a new address takes only signed posts, but no screen gave the person the secret to sign with.

## Decision

- **An address is a preset, as data** (`src/shell/sys/mcp-presets.json`, "Webhook"): a server of yours that takes plain posts, with one op, `send`. Settings › Connections saves it like an MCP server.
- **Off until set up.** The person types the address, connects it, and makes a rule that names it. The rule lists the fields; no others go. Only Workflows is offered it, not apps or the Assistant. A test run and the run list name the host. The review of a rule from outside is made from the steps the engine will run, so it names every one, sends first: for a send the host, the hook and what fills each field.
- **A rule that touches a locked app sends nothing.** Refused at the send, whether the app is open or shut: a rule that starts from a locked app, uses one in any step, or uses an app that declares it reads or hears one. Entries locked one by one start no rule at all, and one locked during a `delay` is refused at the send. This is a rule about apps, not about where a value once came from (see Consequences).
- **A redirect is refused**, for these addresses only (`redirect: "manual"`). Following one would send the item and its key header to a host nobody chose (307), or lose the item and still say sent (302). Browsers, and `expo/fetch`, which is `fetch` on the phones since Expo 58, honour the setting: read in Expo's Swift and Kotlin sources, not tried on a phone.
- **One reading of a rule.** Import, review, approval, test and run all take `asRun` (`packages/runner/automation.ts`). A rule whose parts aren't of the kind they are read as, such as steps written as a mapping, never runs.
- **What waits after a `delay` is limited** to 1,000,000 characters for all workflows together. Past that a new run fails and says so; those waiting stay.
- **The answer is the step's result**, at most 64 KB, the limit of a post coming in.
- **Copy token** beside the address copies the secret that posts to this device are signed with. It is not shown.
- The existing gates stay: the approval a sending step needs, the manager's list of hosts, https only, the call log without content, one try per post.

No port is opened and no tunnel made. The format of rules is unchanged.

## Why

It adds one preset and no new step type, trigger, screen or store. The answer of the same request is the simplest way back in: it needs no relay.

## Alternatives considered

- A built-in connector: the empty table is a decision with a test; and its address "ask" is checked against a manager's host list as the word "ask".
- The Workflows app bringing its own connector: it would need the `web` permission, so everybody would be asked again.
- An n8n client on its API: ties us to one product and needs a key that can do far more.
- n8n as an MCP server: works today and stays possible, but needs a tool per flow.

## Consequences

Every step type, trigger and mode a rule can use today is still there and runs as before. The answer and the lock rule apply only to a webhook address: for other connectors a step's result stays empty and a locked, open app's item is still sent, as now. Closing that second gap would stop rules people have, so it needs its own decision.

A copy that a person, an app or another rule puts in an unlocked app can be sent. The lock follows the app, not the item.

A service that refuses browsers can't be reached from the web or the Mac app this way. The steps in n8n were checked against its public documentation on 27 December 2026, not run against a live n8n; the tests use a local fake server.

### What could move out later, and what it would cost

Nothing here is decided. Each needs a count of saved rules first, which we don't have: rules stay on the device.

| Part | What people would lose |
| --- | --- |
| `repeat` (`count`, `while`, `until`, `for_each`) | Loops offline and without a server; rules with one would have to be made again elsewhere |
| `parallel` | Little: the same steps in order do the same, only slower |
| `choose` | Little for new rules (`if` / `else` nests), but it is part of the Home Assistant format people paste |
| `mode: queued`, `restart`, `parallel` and `max` | Control over runs that overlap; many quick items could be skipped or doubled |
| Trigger `template` with `poll` | Watching a web address with no server of one's own |
| Trigger `connector` | "New in a connected service" with no server; the service would have to post instead |
| `variables`, `stop` | Little saved: a few lines each |

Not candidates: `add_item`, `set_field`, `run_action`, `command`, `notify`, `speak`, `delay`, `if`, and the triggers on lists, time, battery, network, place, Wi-Fi, Bluetooth, focus, events and webhooks. They act on this device, which an outside tool can't.

Also found: `packages/runner/pipeline.ts` (74 lines) is reached by no rule, no screen and no script, only by its own test. It stays, because two published contracts (`action.pipeline-run`, `job.envelope`) name it as their owner.
