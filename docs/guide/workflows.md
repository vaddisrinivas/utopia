---
title: Workflows
summary: Rules that move items between your apps, or react to time, battery, network and outside services.
---

# Workflows

Workflows are "when this happens, do that" rules. You build them in the Workflows app. You can add an item to a list, notify yourself, read something aloud, change a field, or run an app's action.

Nothing moves between apps unless you switch those apps on first.

## Turn it on

1. Open **Settings → Data → Your data & workflows**.
2. Switch on each app a rule may use. Only switched-on apps show up in the Workflows app, and only by list name, never their data.
3. Open the Workflows app and tap **＋ New workflow**, or start from a one-tap recipe (for example **New note → notify me**).

## Build a rule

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

Pick **Every** hour, day, week or month, and **At** a time such as 08:00. No list is needed. It runs once each time it comes due, never a backlog. Timed rules run while Utopia is open, and once when you come back to it. While Utopia is closed, phones run them when the system allows: Android about every 15 minutes (sometimes later), iPhone and iPad when the system chooses, often hours apart. For an exact time, use a reminder. Templates can use `{date}` and `{time}`.

### Battery

Pick **Drops below** or **Goes above** a percent, **Starts charging** or **Stops charging**. It fires once when the state is reached, and again only after it has gone back. Templates can use `{level}`. A web browser without battery information never fires this.

### Network

Pick **Goes offline**, **Comes back online** or **Joins Wi-Fi**. Same rule: it fires once per change.

### Place (phones only)

Fires when you arrive at or leave a spot: a point on the map plus a radius of at least 100 metres.

- The Workflows editor has no place option yet. Place rules are saved as rule data.
- Utopia asks for background location the first time you save one.
- iPhone watches at most 20 places. Extra rules are left off, and the inbox tells you.
- Web, Mac app and Windows can't watch places, so a place rule does nothing there. On iPhone, a Shortcuts *Arrive* or *Leave* automation can open an [action link](action-links.md) instead.

### Wi-Fi name, Bluetooth device, Do Not Disturb (phones only)

Rules made from [Modes](modes.md) (or saved as rule data) can fire on the phone's own state. Each fires once when it starts, or with `on: "leave"` once when it ends:

- `when: "wifi"`, `is`: the network's name. Utopia needs location allowed to read the name; it asks when you add the rule.
- `when: "bluetooth"`, `is`: part of a connected device's name, like "car" or "Buds". On Android Utopia asks for Nearby devices. On iPhone only audio devices count (headphones, the car, CarPlay).
- `when: "focus"`, `is`: `on` for any, or on Android `dnd`, `priority`, `alarms` or `none` (the Do Not Disturb filter). On iPhone a Focus counts only once you add Utopia's filter to it (see [Modes](modes.md#iphone-focus)).

While Utopia runs they fire at once. Closed, they're checked in the next background run, so up to about 15 minutes late on Android and whenever iOS allows on iPhone.

### Connector

**New in a connected service.** Pick what to watch from an account you connected (see [Connectors](connectors.md)). It checks every few minutes while Utopia is open, and fires once for each new item, never for what was already there (at most 20 at a time). Templates can use `{title}`, `{url}` and the item's other fields.

### Webhook

**A webhook arrives.** Another service (n8n, Zapier, GitHub, a script) posts JSON to an address on your relay. Tap **📋 Copy the address** in the editor. The relay seals each post so only this device can open it, and keeps it 3 days at most. You can limit it to posts where a field has a value. This needs a relay; without one there is no address.

## Then (actions)

Pick one or more:

- **Add to a list.** Pick an opted-in app's list. Fill its fields with `{field}` values. If you leave fields blank, Utopia matches text, link, file and date by the roles each list declares.
- **🔔 Notify me.** Sends a notification with your message.
- **🗣️ Read aloud.** Speaks your message, and leaves it in your inbox.
- **Run an app's action.** Runs an action of a switched-on app in the background. The item arrives as the action's event. Only actions that need no screen are offered.
- **Call a connector.** Sends the item to a connected service, such as adding a row to a Notion database.
- **✏️ Change the item.** Sets fields on the item that started the rule. Not available for "removed".

Results land in your inbox. A failure is recorded and also sent to the inbox.

## Several steps, conditions and delays

A rule can also have a list of `steps`, run in order. Each step can use what an earlier one made: `{steps.1.id}` is the id of the item step 1 added, `{steps.1.text}` what a run said. Steps can run an app's action, run a Utopia command that takes nothing away, add to a list, notify, wait (`delay`: `30s`, `10m`, `2h`, `1d`), or branch with `if`, `do` and `else`.

A rule's `if` is a condition on the item, in the same expressions apps use, such as only when `done` became true.

Rules can also start on an event: another app's (for example a timer finishing), a Utopia command running, or a webhook post that names a `topic`.

**Ask AI.** Tell the assistant what you want ("when I finish a task, add it to my journal"). It drafts the rule, shows it with a test run, and adds it only when you allow it.

**Suggestions.** The assistant can suggest rules from the apps you have, such as sending new notes to your tasks.

**One device.** Each rule runs on one device, so your synced phone and laptop never both run it. A rule you made runs on the device you made it on.

The format is described in `docs/design/channel.md` in the source.

## Dry run

Open **Settings → Data → Your data & workflows**. Under **Workflow rules**, tap **Test** on a rule. It shows what it *would* do for the newest item in its list, without doing it. A broken rule says "Would fail" and why.

**Recent runs** on the same page shows the last runs: which rule, which item, what it did, and what failed. Tap **Refresh** to update it.

## Limits

- Changes that arrive by sync fire nothing.
- A rule that feeds another rule is fine. A loop stops after a few hops.
- Rules on a phone run only while Utopia is open or when the system wakes it.

## Where it works

| Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- |
| Yes, except place rules and rules while closed | Yes, except place rules and rules while closed | Yes, including place rules | Yes, including place rules |
