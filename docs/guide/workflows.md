---
title: Workflows
summary: Workflows in Home Assistant's automation format: triggers, conditions and actions that move items between your apps, or react to time, battery, network and outside services.
---

# Workflows

Workflows are "when this happens, do that" rules. You build them in the Workflows app. You can add an item to a list, notify yourself, read something aloud, change a field, or run an app's action.

Workflows are written in [Home Assistant's automation format](https://www.home-assistant.io/docs/automation/): `alias`, `id`, `mode`, `triggers`, `conditions` and `actions`. If you know that format, you already know this one. The builder below makes the same thing without typing, and you can show, edit and paste any workflow as [YAML](#write-it-as-yaml). Workflows made earlier keep working.

Nothing moves between apps unless you switch those apps on first.

## Build with blocks

Next to the YAML box, tap **Build with blocks**. Snap together triggers (**When**), conditions (**Only if**) and actions (**Then**: notify, say, add an item, run an app's action, wait, if/else, choose, repeat). Pick one of your workflows to change it, or start a new one, then tap **Apply**. It is the same Home Assistant automation as the YAML box, so a workflow built from blocks opens as YAML and the other way round. Anything the blocks have no piece for stays as an **other (JSON)** block, so nothing is lost. Where you put the blocks is kept in the workflow's `ui` key, which the engine ignores; if you change the YAML by hand, the blocks are laid out again.

The editor is a page Utopia carries and works offline on the web, phones and the Mac. Zoom with the wheel or a pinch; to delete a block, drag it to the block list.

## Write it as YAML

At the bottom of the Workflows app, tap **Show mine as YAML**. Change it, then tap **Apply**. A list replaces your workflows. One workflow is added, or replaces the one with the same `id`. JSON works there too, and the one-tap recipes put their YAML in the same box.

```yaml
alias: Done tasks go in my journal
id: done-to-journal
mode: single            # single (default), restart, queued or parallel; `max` limits queued and parallel
triggers:
  - trigger: state
    entity_id: tasks/tasks     # an opted-in app's list: app/list
    event: changed             # added, changed or removed
    attribute: done
    to: true
conditions:                    # all must hold; and, or, not work too
  - condition: template
    value_template: { "!=": [{ var: item.title }, ""] }
actions:                       # run in order; {field} is a field of the item
  - action: add_item
    target: journal/entries
    data: { text: "Finished {title}" }
  - delay: "00:10:00"
  - action: notify
    data: { message: "{steps.1.text} is in your journal" }
```

An error says what is wrong in plain words. A workflow that can't run says why and what to do: beside it in **Your data & workflows**, above it in the YAML, and once in the inbox.

### Triggers

`triggers:` is a list (the singular `trigger:` works too). Each one starts with `trigger:` (or `platform:`). A workflow with several triggers runs for any of them.

| `trigger:` | What starts it |
| --- | --- |
| `time` | `at: "08:00"`. Add `weekday: [mon, fri]` for some days. |
| `time_pattern` | `minutes: "/15"` (every 15 minutes) or `hours: "/2"`. Or `minutes: 30` for half past, every hour. |
| `state` | An item in a list: `entity_id: app/list`, `event: added \| changed \| removed` (default `changed`), `attribute` with `to`, `from` or both for one field becoming (or leaving) a value. |
| `numeric_state` | `entity_id: battery` with `above` or `below` a percent. Or a list: `entity_id: app/list`, `attribute`, `above`, `below`. |
| `zone` | `lat`, `lng`, `radius` (metres), `event: enter \| leave`. Phones only. |
| `event` | `event_type: timer.done`: a message on the data channel (an app's event, a command, a webhook that names a `topic`). |
| `webhook` | A post to your relay address. Add `field` and `is` to filter. |
| `template` | A condition you define yourself: see [Your own trigger](#your-own-trigger). |
| `connector`, `network`, `battery`, `wifi`, `bluetooth`, `focus` | Utopia's own, as described below. Any fields go as written, for example `trigger: connector`, `use: notion/rows`. |

Give a trigger an `id:` and test it in a condition with `condition: trigger`, `id: …`.

### Conditions

`conditions:` is a list. All of them must hold.

- `condition: and | or | not`, each with its own `conditions:`.
- `condition: state` with `attribute` (the item's field) and `state` (a value, or a list of values).
- `condition: numeric_state` with `attribute`, `above`, `below`.
- `condition: time` with `after`, `before` and `weekday`.
- `condition: trigger` with `id`.
- `condition: template` with `value_template`: JsonLogic (`{"==": [{"var": "item.done"}, true]}`) or the same expressions apps use. It can look at `item`, `before`, `steps`, `trigger.id` and `now` (`time`, `date`, `weekday`).

### Actions

`actions:` run in order. Each one's result is `{steps.N}` for the ones after it.

| Action | What it does |
| --- | --- |
| `action: add_item`, `target: app/list`, `data` | Adds an item. Leave `data` out and Utopia matches text, link, file and date by the roles each list declares. |
| `action: notify` or `speak`, `data: {message, title}` | Notifies you, or reads aloud (and leaves it in your inbox). |
| `action: set_field`, `data` | Changes fields of the item that started the workflow. |
| `action: run_action`, `target: app/action` | Runs an app's action in the background. `data` is its event (the item, if left out). |
| `action: command`, `target: id` | Runs a Utopia command that takes nothing away. |
| `action: connector`, `target: account/op`, `data` | Calls a connected service. Only a [webhook](n8n.md) gives its answer to later steps. |
| `delay` | `"00:10:00"`, `{ minutes: 10 }`, `600` (seconds) or `10m`. |
| `variables` | `{ who: "{name}" }`: later actions and conditions read `{who}`. |
| `if`, `then`, `else` | A list of conditions, then the actions for each case. |
| `choose` | `- conditions: […]` with `sequence: […]`, and a `default`. |
| `repeat` | `count`, or `for_each` a list, or `while` / `until` conditions, with a `sequence`. At most 100 times. `{repeat.index}` and `{repeat.item}` say where it is. |
| `parallel` | Several actions at once. |
| `stop` | Ends the workflow, with a reason (`error: true` to count it as a failure). |

A `delay` can't sit inside `if`, `choose`, `repeat` or `parallel`: put it before them. `wait_for_trigger`, and `for`, `not_from` and `not_to` on a trigger, aren't supported yet: a workflow with one doesn't run, and says so. Use `delay` for `for`, and a condition for the other two.

### Modes

`mode` says what happens when a workflow starts again while it is still running:

- `single` (the default): the new run is skipped.
- `restart`: the old run stops, and the new one starts.
- `queued`: the new run waits its turn.
- `parallel`: both run.

For `queued` and `parallel`, `max` is how many may be running or waiting (10 if you don't say).

Several items that arrive at once (three new mails, an import) each get their run in every mode: one after another, or `max` at a time with `parallel`.

### Your own trigger

A trigger doesn't have to be one Utopia ships with. A `template` trigger asks something on a timer, tests the answer, and fires when the test turns from false to true, and not again while it stays true:

```yaml
alias: Tell me when it's hot
id: hot
triggers:
  - trigger: template
    poll:
      url: https://example.com/weather.json   # https only; or use: account/op for a connector
      every: 10m                              # 1 minute at least, 5 minutes if you leave it out
    value_template: { ">": [{ var: value.temp }, 30] }
actions:
  - action: notify
    data: { message: "It is {temp} degrees" }
```

`value` is what came back (JSON is read for you), and its fields are `{temp}` in the actions. With no `poll`, the template looks only at the clock (`now`). A poll that fails is noted in the device log and tried again at the next check.

## Turn it on

1. Open **Settings → Your data**.
2. Switch on each app a rule may use. Only switched-on apps show up in the Workflows app, and only by list name, never their data.
3. Open the Workflows app and tap **＋ New workflow**, or start from a one-tap recipe (for example **New note → notify me**).

## Build one in the app

The builder makes a workflow with a form, saved in the older format described under the headings below. **Show mine as YAML** turns it into the format above.

A rule has three steps: **1 · When…**, **2 · Then…** and **3 · What to write**. Write `{field}` anywhere to fill in a value from the item that started the rule, like `{title}` or `{amount}`. Tap **Save workflow**.

Use the **On** switch on a rule to pause it.

## When (triggers)

### Item added

Starts when a new item lands in a list you pick. This is the default.

### Item changed

Starts when an item in a list is edited. Optionally name a field and a value ("only when `done` becomes `true`").

### Item removed

Starts when an item is deleted from a list. You can't use "change the item" here, because the item is gone.

### Time

Pick **Every** hour, day, week or month, and **At** a time such as 08:00. No list is needed. It runs once each time it comes due, never a backlog. Timed rules run while Utopia is open, and once when you come back to it. While Utopia is closed, Android runs them about every 15 minutes (sometimes later). iPhone and iPad run them only while Utopia is left open in the background, when the system chooses, often hours apart. For an exact time, use a reminder. Templates can use `{date}` and `{time}`.

### Battery

Pick **Drops below** or **Goes above** a percent, **Starts charging** or **Stops charging**. It fires once when the state is reached, and again only after it has gone back. Templates can use `{level}`. A web browser without battery information never fires this.

### Network

Pick **Goes offline**, **Comes back online** or **Joins Wi-Fi**. Same rule: it fires once per change.

### Place (phones only)

Fires when you arrive at or leave a spot: a point on the map plus a radius of at least 100 metres.

- The Workflows editor has no place option yet. Place rules are saved as rule data.
- Utopia asks for background location the first time you save one. Choose **Always** (Android: **Allow all the time**). With **While Using the App**, no place rule runs, not even while Utopia is open.
- On iPhone and iPad a place rule runs only while Utopia is open or left open in the background. Once you or the system closed Utopia, it comes late (when you open Utopia again) or not at all. For a reminder that must come, use Apple's Reminders or an automation in Shortcuts.
- iPhone watches at most 20 places. Extra rules are left off, and the inbox tells you.
- Web, Mac app and Windows can't watch places, so a place rule does nothing there. On iPhone, a Shortcuts *Arrive* or *Leave* automation can open an [action link](action-links.md) instead.

### Wi-Fi name, Bluetooth device, Do Not Disturb (phones only)

Rules made from [Modes](modes.md) (or saved as rule data) can fire on the phone's own state. Each fires once when it starts, or with `on: "leave"` once when it ends:

- `when: "wifi"`, `is`: the network's name. Utopia needs location allowed to read the name; it asks when you add the rule.
- `when: "bluetooth"`, `is`: part of a connected device's name, like "car" or "Buds". On Android Utopia asks for Nearby devices. On iPhone only audio devices count (headphones, the car, CarPlay).
- `when: "focus"`, `is`: `on` for any, or on Android `dnd`, `priority`, `alarms` or `none` (the Do Not Disturb filter). On iPhone a Focus counts only once you add Utopia's filter to it (see [Modes](modes.md#iphone-focus)).

While Utopia runs they fire at once. Closed, they're checked in the next background run, so up to about 15 minutes late on Android. On iPhone that run comes when iOS allows, and only while Utopia is left open in the background; else when you open it.

### Connector

**New in a connected service.** Pick what to watch from an account you connected (see [Connectors](connectors.md)). It checks every few minutes while Utopia is open, and fires once for each new item, never for what was already there (at most 20 at a time). Templates can use `{title}`, `{url}` and the item's other fields.

### Webhook

**A webhook arrives.** Another service (n8n, Zapier, GitHub, a script) posts JSON to an address on your relay. Tap **📋 Copy the address** in the editor. The relay seals each post so only this device can open it, and keeps it 3 days at most. You can limit it to posts where a field has a value. This needs a relay; without one there is no address.

**Posts must be signed.** A new address has a secret: with a [webhook](n8n.md) added in Settings → Connections, **Copy token** there copies it. The sender adds `ts` (the time in milliseconds) and `sig` (the HMAC-SHA256, in hex, of `ts.` followed by the rest of the JSON, using the secret) to what it posts. A post may wait on the relay (up to 3 days) before your device takes it: `ts` must be within 5 minutes of the time the relay received it, so keep both clocks right (a relay from before this is judged by when the device takes it). Unsigned, forged, late-sent, repeated or over 64 KB posts are dropped and logged. A post leaves the relay once its run is recorded; one cut off mid-run is reported in Your data, not run again. Addresses made before this accept unsigned posts until you make a new one.

## Then (actions)

Pick one or more:

- **Add to a list.** Pick an opted-in app's list. Fill its fields with `{field}` values. If you leave fields blank, Utopia matches text, link, file and date by the roles each list declares.
- **🔔 Notify me.** Sends a notification with your message.
- **🗣️ Read aloud.** Speaks your message, and leaves it in your inbox.
- **Run an app's action.** Runs an action of a switched-on app in the background. The item arrives as the action's event. Only actions that need no screen are offered.
- **Call a connector.** Sends the item to a connected service, such as adding a row to a Notion database, or to [n8n or any web address](n8n.md).
- **✏️ Change the item.** Sets fields on the item that started the rule. Not available for "removed".

Results land in your inbox. A failure is recorded and also sent to the inbox.

## Several steps, conditions and delays

A rule can also have a list of `steps`, run in order. Each step can use what an earlier one made: `{steps.1.id}` is the id of the item step 1 added, `{steps.1.text}` what a run said. Steps can run an app's action, run a Utopia command that takes nothing away, add to a list, notify, wait (`delay`: `30s`, `10m`, `2h`, `1d`), or branch with `if`, `do` and `else`.

A rule's `if` is a condition on the item, in the same expressions apps use, such as only when `done` became true.

Rules can also start on an event: another app's (for example a timer finishing), a Utopia command running, or a webhook post that names a `topic`.

**Ask AI.** Tell the assistant what you want ("when I finish a task, add it to my journal"). It drafts the rule, shows it with a test run, and adds it only when you allow it.

**Suggestions.** The assistant can suggest rules from the apps you have, such as sending new notes to your tasks.

**One device.** Each rule runs on one device, so your synced phone and laptop never both run it. A rule you made runs on the device you made it on.

The older format (`when`, `on`, `then`, `steps`) is described in `docs/design/channel.md` in the source. It runs on the same engine: an automation is turned into these rules, one for each trigger.

## Dry run

Open **Settings → Your data**. Under **Workflow rules**, tap **Test** on a rule. It shows what it *would* do for the newest item in its list, without doing it. A broken rule says "Would fail" and why.

**Recent runs** on the same page shows the last runs: which rule, which item, what it did, and what failed. Tap **Refresh** to update it.

## Limits

- Changes that arrive by sync fire nothing.
- A workflow that has `delay` keeps its place for later, but a `mode` doesn't count a run that is waiting on a delay as running.
- A rule that feeds another rule is fine. A loop stops after a few hops.
- Rules on a phone run only while Utopia is open or when the system wakes it. An iPhone or iPad wakes it only while it was left open in the background.

## Staying safe

- A workflow that came from outside (a link, a pack), or that was changed after you approved it, waits: it doesn't run until you tap **Approve** in Data. What you make here yourself (the form, the blocks, YAML, Ask AI, a mode's rule) doesn't wait, and approves nothing but itself. What a changed copy of the Workflows app hands in does wait. The inbox tells you once about each one that waits. The screen lists the apps and hosts it uses and the steps that can't be taken back.
- A step that sends, pays, posts or deletes runs only if you approved the workflow with it. **Revoke approval** takes that away.
- A run that fails partway puts back what it changed (and keeps a copy of that half-done state).
- Too many runs at once are skipped, and one run stops after 500 steps or 5 minutes.
- Each run in the list says what started it and what it did.

## Where it works

| Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- |
| Yes, except place rules and rules while closed | Yes, except place rules and rules while closed | Yes, including place rules | Yes, including place rules |
