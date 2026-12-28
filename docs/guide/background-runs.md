---
title: Background Runs
summary: What runs while Utopia is closed on each device, and how to get always-on runs.
---

# Background Runs

Some things in Utopia run on their own: an app's schedule ("reset every midnight"), a workflow that watches the clock, battery, or a connector. This page says when they run. It depends on your device.

## What runs on its own

- **App schedules.** An app can run an action every hour, day, week or month. The app page and Discover sheet show it as "Runs Reset day every day at 00:00".
- **Runs an app asks for.** An app with the `background` permission can ask to run one of its own actions every hour, day, week or month while it is running (`{"native": "background", "args": {"run": "sync", "every": "day", "at": "07:00"}}`). It runs like a schedule entry: only once you have allowed the app, never with anything that needs the screen, and a failure reaches the Inbox once. At most five per app, kept on this device only.
- **Workflows.** Rules based on time, battery, network, place, a connector, or a webhook. See [Workflows](workflows.md).

Both are listed with their runs in Settings → Your data. An app that asks for permissions must be allowed first (open it once). Installing an app runs nothing.

## While Utopia is open

Utopia checks at start, when you come back to it, and every minute. If something came due while you were away, it runs once. It never piles up a backlog.

## While Utopia is closed

| Device | What happens |
| --- | --- |
| Web | Nothing. It catches up when you open it. |
| Mac app | Nothing. It catches up when you open it. |
| Android | About every 15 minutes, sometimes later |
| iPhone, iPad | Only while Utopia is left open in the background: when the system chooses, often hours apart. Nothing once you swiped it away or the system closed it, which it may do at any time. It catches up when you open it |

Utopia also notes this wherever schedules are shown.

For an exact time, use a reminder. On phones the system delivers reminders even with Utopia closed. On the web they work only while a tab is open, and missed ones land in the Inbox. The Mac app holds reminders as a phone does, so they arrive with its window closed.

Place rules ("when I arrive") use the phone's own location watching. They ask for background location when you save the first one. Choose **Always** (Android: **Allow all the time**), or no place rule runs. On iPhone and iPad they too need Utopia open or left open in the background: once it was closed, a rule comes late or not at all.

## What a run can do

A run without a screen has the same gates as the app: your consent, your switches, and the call limits. It refuses anything that needs you there: a picker, a camera scan, a share sheet. If a schedule fails, the Inbox tells you once.

## The always-on option

For exact, steady runs, leave a [runner](runner.md) on a computer that stays on. It checks every 15 minutes by default and can send a push to your phone. Its data file lists each pass, so you can see it ran: see that page.

## Where it works

| Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- |
| Only while open | Only while open | Only while open or left open in the background, system-timed | Yes, about every 15 min |

Webhook-fired rules also add a ledger record (`source: "webhook"`, `flow`, `ok`, `error`) next to the per-pass ones.

## Your own agents

Agents Studio (`apps/agents-studio.utopia.json`, made from `specs/apps/agents-studio.spec.json`) keeps a list of agents you define: name, goal, what each may do (for example `notes.*`), how often it runs and a daily call budget. Switching one off pauses it. Steps an agent wants to take wait in the Inbox for your approval. Its family files are `catalog/families/agents.features.json` and `agents.template.json`.
