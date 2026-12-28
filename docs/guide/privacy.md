---
title: Privacy Dashboard
summary: See what each app read, which outside services it called and who it shares with, and switch any of it off.
---

# Privacy Dashboard

The privacy dashboard shows, for each app, what it did with your device and your accounts, at a glance. Everything shown stays on your device. Nothing here syncs, backs up or is sent anywhere.

Every change is made on the app's own **Permissions** (see below), so there is one place per app. Each row here opens it.

![Settings → Privacy](img/settings-privacy.png)

## Open it

**Settings → Privacy**. Each installed app is one read-only row: what it may use, whether it is allowed, how much it used this week, who it called and who it shares with. Tap a row to open that app's settings, at **Permissions**. You can also open any app's page from **Settings → Apps**, from the app's menu → **Settings**, or by holding its icon on the home screen and tapping **Settings**.

## What Utopia itself fetches

Opening Discover or an app fetches the signed list of published tools, with its kill switch, from `apps.thetechcruise.com`. The request carries none of your data.

## Allowed once

When you first open an app, it lists everything it asks for (its permissions, outside hosts, accounts, other apps' data) and you tap **Allow & open** once. That one approval covers all of it. It is for the app as the page showed it: if the app changes while the page is open, nothing is allowed and the page shows the new version. Bringing an older copy back from Recently removed never restores something you took back or switched off later. Your phone or browser still asks for its own permission (camera, location) the first time the app uses it.

If an update asks for something new, you are asked once, for just the new things. What you allowed before stays allowed.

## Permissions

On the app's settings page, **Permissions** shows:

- **Allowed to use everything it asks for**: one switch to take the approval back. The app asks again the next time you open it.
- One switch per permission the app's device calls need: **<App> can use the camera**, **… notifications**, and so on. Switch one off and Utopia refuses that app's calls to it.
- One switch for each other app it reads. Under it, the apps that may read this one, each opening its own page.
- **Workflows can use** and **Links can run** switches (see [Workflows](workflows.md)).
- A line like "used the microphone 3 times this week". Utopia records only which permission was used and when, never what was read.

### What it called

If the app used an outside service, such as a connected account or an MCP server (see [Connectors](connectors.md)), it appears under **Permissions**: one switch per account, then the last 8 calls. Each shows the account, the operation name, "ok" or "failed", and the time.

The log keeps only those four facts, and only the latest 200 calls overall. It never keeps what was sent, what came back or any token. Calls made by [Workflows](workflows.md) show under the app name "workflows".

### Who it shares with

If you share an app's data live (see [Sharing](sharing.md)), **People** on its settings page shows who is in, your role (owner, editor or viewer) and the relay it goes through. As the owner, tap **Stop sharing** to close the space; as a member, tap **Leave**. The data stays on your device either way.

## Clear the log

- **Clear call log** under an app's **Permissions** removes one app's entries.
- **Clear the call logs** on **Settings → Privacy** removes everything.

This doesn't change what any app is allowed to do.

## What leaves your device

Nothing else makes a network request on your behalf. This table is checked against the code that sends each one.

| Feature | What leaves | Where to | How to stop it |
| --- | --- | --- | --- |
| AI assistant | Your question and the context you sent with it | The AI provider you chose, with your own key | Settings → AI: empty the key, then Save & test |
| Live play | Sealed game moves and controller input while you host or join a live game | The relay the host chose | Leave the game; nothing is sent outside one |
| Sync | Encrypted changes (the relay never sees plain data) | Your relay | Settings → Storage: This device only |
| Folder and cloud storage | Encrypted library files and backups | The folder or cloud you picked | Settings → Storage: Forget the folder |
| Drive services | Encrypted files | Google Drive, Drime, WebDAV, OneDrive or Dropbox, as you chose | Settings → Storage: Disconnect Google Drive or Disconnect Drime, Sign out, or This device only |
| Connectors and MCP servers | What an allowed app asks them | The server or account you connected | The app's settings → Permissions: turn off its account |
| Tool packs | The request for the pack file (no data of yours) | The tools host | Don't open the tool |
| Shared spaces | Encrypted shared changes | The relay of the space | The app's settings → People: Stop sharing |
| App sources and installs | The request for a list or app file (no data of yours) | The source or link you added | Settings → App sources: delete its line and save |
| Publishing | The rows of a list you publish, not encrypted: anyone with the link can read them | Your relay | Settings → Your data → Publish a list: turn its formats off |
| Usage counts | Nothing. They stay here unless you copy the text and send it | You decide, by hand | Settings → Privacy: switch off, delete |
| Crash reports | A crash report you choose to send | The address in the report sheet | Settings → Diagnostics: don't send |
| Problem reports | What you wrote and the lines you left ticked, only when you tap a button | Your clipboard, the app you pick in the share sheet, or the project's public page on GitHub | Settings → Report a problem: don't send |

### The list of hosts

**Settings → Privacy → Who this device has talked to, by day** shows every outside host this device contacted in the last seven days, with a count (and how many were blocked). Every request from the shell, apps, flows, sync and the assistant goes through one gate that checks your administrator's and build's host lists first, then writes one line: the time, who asked, the host, the method, bytes out and in, and whether it was allowed. It never records the path, the query or what was sent. The log keeps the last 2000 requests, stays on this device and is never synced. **Clear this list and the call logs** empties it.

## Usage counts (off by default)

You can let Utopia count how often features are used, to see whether they get used. It is **off** until you switch it on (**Settings → Privacy**, the usage counts switch), there is no account and no server, and Utopia never sends them.

- It keeps only a name for the feature (such as `app.opened`) and a count per day. Never an app's data, ids, text, names or what you typed.
- The counts stay on this device. To share them, **Copy usage counts** and send the text yourself.
- **Delete usage counts** empties them. Switching off stops counting at once.
- A damaged counts store is read as empty and off.

For the people who read the files: `scripts/metrics-report.mts file.json ...`, kept in `handtools/` of the `tools` branch, prints, per file, active days and whether the person came back the next day (d1) and a week or more after the first day (d7).

## Other places to look

- **Settings → Your data** summarises which apps share data, which read each other's data and which can run in workflows or action links; each row opens that app's **Permissions**, where you change it.
- **Settings → Diagnostics** lists the latest 20 things that went wrong, kept on this device. Messages are stripped of any values. **Copy diagnostics** copies only those lines with app ids, versions and the build, never your data or secrets.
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

## Report a problem

**Settings → Report a problem** (also in Help, in search, and as **Send this problem** where a screen or an app fails) helps you tell the people who make Utopia what went wrong. Utopia sends nothing by itself: you write what happened, see every line that would go, untick any of them, and choose:

- **Copy** puts the text on the clipboard.
- **Share with your mail or messages** hands it to your device's share sheet. The button is missing in a browser that has none.
- **Open the public page** opens a new issue on the project's GitHub page with the text filled in. Opening it hands the text to GitHub. Once you submit it there, everyone can read it. The page needs a GitHub account and a connection (Copy needs neither), and the filled-in address stays in the browser's history. A text too long for a web address is copied instead, for you to paste.

The lines are put together from known-safe facts, not cut out of a log: the version and build, the kind of device and its system or browser, the screen, and from the last week up to three crashes and five failures. An error is written only as one of a fixed list of phrases (`src/shell/sys/report-known.json`), with the place in Utopia's own code. Any other error says that its message is left out. App names, your data, people, addresses, codes and keys are never in it, except where you type them yourself.

What you typed and ticked is kept in memory only and is gone when you leave the page.

## Where it works

| Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- |
| Yes | Yes | Yes | Yes |

## Limits

- Publishing a list to the web isn't shown on this dashboard yet. Find it under **Settings → Your data → Publish a list…**.
- Only calls made through Utopia's connectors are logged. Anything an app opens in your browser isn't.

Usage counts are a switch: it shows whether counting is on (off by default).
