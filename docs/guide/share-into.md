---
title: Share Into Utopia
summary: Send text, links, photos and files from other apps into a list in one of your Utopia apps.
---

# Share Into Utopia

Utopia appears in the Share menu of your phone and installed browser. Share a link, a bit of text, a photo or a file from any app, and choose which of your Utopia apps keeps it. It lands as a new item in that app's list.

## Share something to Utopia

1. In another app, tap **Share** and choose **Utopia**.
2. Utopia opens a **Save to…** screen with a preview of what you shared.
3. Pick the app and list. Type in **Which app?** to narrow the list.
4. The item is saved at the top of that list and the app opens. A note in your inbox says "Saved to <app>".

What you can share:

- Text.
- A web link.
- A photo (iPhone: one image; Android: any image).
- A video.
- A file.

On iPhone, Utopia accepts one item at a time. On Android it accepts text, images, video and JSON files.

## Where it goes

Utopia lists every list in every app you have. The best fits come first, then the apps you used most recently.

A list can say which of its fields take a shared **text**, **link**, **file** or **date**. Lists that say so rank first, and a list that takes links ranks higher for a shared link. A shared link or file lands in the field meant for it.

For lists that say nothing, Utopia guesses from the field names it already uses, such as `title`, `url` or `image`. Other fields are filled with a blank, `false`, `0`, or today's date for date fields.

The same field matching decides where a [workflow](workflows.md) puts an item it adds.

## Share an app file

If you share a Utopia app file (a file ending in `.utopia.json`), Utopia doesn't ask which list. It opens the install screen instead, which shows what the app asks for. See [Getting started](getting-started.md).

## On the web

Install Utopia as an app from **Chrome or Edge** (install icon in the address bar, or the browser menu). Then it shows up in the browser's and your system's Share menu, and can open `.json` files directly. Safari can't share into web apps. Open the page without anything shared and you'll see "Nothing was shared".

A shared file is kept in the app's own storage until you save it.

## Where it works

| Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- |
| Yes, installed from Chrome or Edge; not Safari | No, the Mac app can't receive from the Share menu yet | Yes, one item at a time | Yes, text, images, video and JSON |

## Limits

- One shared item at a time on iPhone.
- If no app has a list yet, the screen says "No app has a list to keep this in yet".
- Files other than images, video and JSON may not show Utopia in the Android Share menu.

Relay "nostr" (the default when none is typed) and "nostr:wss://..." run through the Nostr transport (packages/sync/nostrRoute.ts) for every live-share call, including the inbox and close; only an http(s) relay uses `/s/<id>` URLs.
