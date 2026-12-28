---
title: Publishing Apps and Lists
summary: Put a list on the web as a read-only page or feed, and share your apps through a source that shows up in Discover.
---

# Publishing Apps and Lists

There are two kinds of publishing. You can publish a **list** (such as events or reading notes) as a read-only web page, feed or calendar. Or you can publish your **apps** so other people can find and install them in Discover. Both are optional and off by default.

## Publish a list

Publishing puts one list's data on your relay behind a link. Anyone with the link can read it. Nobody can change your data through it.

You need a relay first: **Settings → Storage → All your devices → More**. See [Storage](storage.md).

### Turn it on

1. Open **Settings → Your data**.
2. Tap **Publish a list…**.
3. Find the list. Each row is "App name — list name".
4. Turn on a format.
5. Tap **Copy …** to copy a link.

The formats:

| Format | What it is |
| --- | --- |
| Web page | A plain page listing the items. Hidden from search engines. |
| RSS feed | One entry per item, for feed readers. |
| Calendar (ICS) | For lists of events only. Subscribe in any calendar app. |
| JSON | The rows as data. |

Each format is on or off on its own.

### Take it down

Turn the formats off. When the last one goes off, the link is revoked and stops working at once. This goes to the relay the list was put on, also when your sync uses another one now or is off. If that relay doesn't confirm it, you see "Still public" and can try again.

A list published with version 2.8.7 or older has no relay noted. The next time you change it, Utopia first takes the page down on the relay you use now; if it never was there, a message in your inbox says that an older page may still be public and how to take it down. The list stays marked **Public** until that relay confirms it.

A list whose app you removed stays public, and stays on this screen with one switch that takes it down. A fresh link gets a new random address, so the old one can't be guessed again.

### What to know

- Published data is **not encrypted** on the relay. That is the point: anyone with the link can open it. Don't publish anything private.
- Sending is manual. A list is sent when you switch a format on, or one of several off. If the list changes later, tap **Send again**: the rows go out as they are now and the links stay the same. Don't switch the only format off to refresh a list: that ends the link, and a new one gets another address.
- A locked app's data is not published while the app is locked. See [One app only](one-app.md).
- If your relay has publishing turned off, you get "Publishing is off on your relay".
- There are no accounts, sign-ins or tracking on the link.

## Publish your apps

### What a source is

A source is a link to a list of app files (an `index.json`). Other people add it to their Utopia, and your apps show up in their **Discover**. When you publish a newer version, they see it as an update.

### Add a source (as a reader)

1. Open **Settings → App sources**.
2. Paste the address, one per line. Only `http` and `https` links count.
3. Tap **Save & refresh**.

It tells you how many apps came from how many sources. Problems with a source show next to that message.

A source is only a list. Each app goes through the same safety check and the same permission screen as any other. A source can't grant permissions. See [Privacy](privacy.md).

### Publish a source (as a maker)

If you can run a command line, publish your apps with the project's script:

```sh
npx tsx scripts/publish.mts ../my-apps
```

It checks every app, signs it, and writes:

- `apps/<id>.utopia.json` for each app
- `index.json`, the light list Discover reads
- `packs.json`, if you have packs
- a README

Then host the folder on any web address. Share the address of `index.json`. People paste it into **App sources**.

Games are published the same way, from `games/`, to a folder of their own:

```sh
npx tsx scripts/publish.mts ../my-games --kind games
```

It writes `games/<id>.utopia.json`, a signed `index.json` and a README, with no packs. People add that `index.json` to **App sources** like any other.

Details:

- Apps that fail the check are not published.
- `--push` sends the repo to GitHub, but only if that remote is private.
- Your key is created on first run and saved as `.utopia-key`. Keep it safe. See [Publisher keys](publisher-keys.md).
- The same script, run for the web build, writes the built-in catalog (`npm run catalog`).

### Discover

**Discover** shows apps from the built-in catalog and from your sources. Games sit under their own **Games** chip, whether they come with Utopia or from a games source. 3D and AR apps that aren't games are under **3D & AR**. The apps we test come first; the others are at the end, under **More apps, not tested**, and a search finds them after the tested ones. Before you install, it shows the permissions the app asks for and who signed it ("Publisher" plus a short code). Tap **Get** to install, or **Get pack** for a pack of apps. Packs are several apps installed at once, in one folder.

### Share a single app without a source

Open an app and use its menu: **QR code**, **QR code with my data**, **Share link** or **Share file**. The link holds the whole app, so it can be sent in a message. "With my data" also includes your data, so only share that with people you trust. Receiving is covered in [Share into Utopia](share-into.md).

## Where it works

| Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- |
| Yes | Yes | Yes | Yes |

Publishing a list needs your own relay on every platform. Running `scripts/publish.mts` needs a computer with the project folder.

## Limits

- Lists are published read-only. There is no way to let others write back.
- No hosted relay is provided.
- Published lists are not refreshed automatically when data changes.
