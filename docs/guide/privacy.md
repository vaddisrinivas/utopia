---
title: Privacy Dashboard
summary: See what each app read, which outside services it called and who it shares with, and switch any of it off.
---

# Privacy Dashboard

The privacy dashboard shows, for each app, what it did with your device and your accounts. You can turn any of it off from the same screen. Everything shown stays on your device. Nothing here syncs, backs up or is sent anywhere.


![Settings → Privacy](img/settings-privacy.png)

## Open it

**Settings → Privacy** (under *Connections*).

You'll see each installed app with three kinds of information.

### What it can read

Under the app's name is a list of its permissions, such as camera, location, notifications, files or health data. Below it, one switch per permission: **Can use the camera**, **Can use notifications**, and so on. Switch one off and Utopia refuses that app's calls to it.

A line like "used the microphone 3 times this week" shows how often the app used each one in the last 7 days. Utopia records only which permission was used and when, never what was read.

### What it called

If the app used an outside service, such as a connected account or an MCP server (see [Connectors](connectors.md)), it appears here: **Called <service>**, then the last 8 calls. Each shows the account, the operation name, "ok" or "failed", and the time.

The log keeps only those four facts, and only the latest 200 calls overall. It never keeps what was sent, what came back or any token.

Calls made by [Workflows](workflows.md) show under the app name "workflows".

To stop an app using an account, tap **Stop <app> using <account>**.

### Who it shares with

If you share an app's data live (see [Sharing](sharing.md)), the app shows **Shared with N people**, your role (owner, editor or viewer) and the relay it goes through.

- As the owner, tap **Stop sharing** to close the space.
- As a member, tap **Leave**.

The data stays on your device either way.

## Clear the log

- **Clear this app's call log** removes one app's entries.
- **Clear all call logs** removes everything.

This doesn't change what any app is allowed to do.

## Other places to look

- **Settings → Data → Your data & workflows** shows which apps share data, which read each other's data and which can run in workflows or action links.
- **Settings → Diagnostics** lists the last 300 things that went wrong, kept on this device. Messages are stripped of any values. **Copy diagnostics** copies only those lines with app ids, versions and the build, never your data or secrets.
- **Settings → Diagnostics → Crash reports** lists errors Utopia didn't catch (see below).
- When you first install or open an app, a consent screen says in plain words what each permission lets it do.

## Crash reports

When something breaks that Utopia didn't expect, it keeps a crash report on this device. Nothing is sent unless you choose to.

Open **Settings → Diagnostics → Crash reports**. The same error happening again counts up on one report instead of adding another. Up to 30 are kept.

Each report holds only:

- the kind of error and its message, with any values taken out: quoted text, links, emails, phone numbers, tokens and keys, long numbers;
- the names of the functions and files it went through, with line numbers. Folders are dropped, so your user name never appears;
- the build, the device kind (web, iOS, Android) and how often and when it happened.

It never holds your data, your app's records, keys or accounts. Tap a report to read every word that would be sent.

Where it goes is set by whoever made this build, in `brand.json` (see [Fork](fork.md)):

- **A GitHub issue link or an email address.** **Send** opens a new issue or email, already filled in. You can read it and change it before you send it yourself.
- **A web address of theirs.** **Send** posts the report sealed to their public key, so only they can read it. Here you can also turn on **Send automatically**, which sends new reports as they happen. It's off until you turn it on.
- **Nothing set.** Reports stay on your device and there is no Send button.

**Forget** removes a report; **Forget all** removes every one. Reports aren't synced or backed up.

## Where it works

| Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- |
| Yes | Yes | Yes | Yes |

## Limits

- Publishing a list to the web isn't shown on this dashboard yet. Find it under **Settings → Data → Your data & workflows → Publish a list…**.
- Only calls made through Utopia's connectors are logged. Anything an app opens in your browser isn't.
