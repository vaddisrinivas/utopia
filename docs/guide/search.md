---
title: Search
summary: Find tasks, notes, places and more across all your apps in one place, on this device.
---

# Search

Search looks inside every app you've allowed and finds items by what's in them: a task, a note, a place, an expense. Results are grouped by app. Nothing leaves your device.


![Search across your apps](img/search.png)

## Search inside your apps

1. On the home screen, tap the **Search your apps** button (the magnifying glass in the header).
2. Type. Results appear as you type, grouped under each app's name with a count.
3. Tap a result to open that app at that item.

The home screen's search box finds items too. Before you type, it offers the last three searches that led you somewhere. They are kept only until you close Utopia, and never stored or synced.

How results are ranked: a match at the start of an item's title comes first, then a match anywhere in the title, then a match in the item's other text. Capitals and accents don't matter, so "cafe" finds "Café".

Each result shows the item's title and a few of its details, like "Amount: 12 · Category: food".

If the page says "Open an app and allow it, then what you add there turns up here", you have no allowed apps with items yet. Open an app and allow it first.

## Search for apps

The search box on the home screen is different. It finds **apps**, folders and tools, including apps you could get from the catalog. It doesn't look inside your data. In the **Command** home layout it's the first thing on the page.

## What gets searched

- The lists inside apps you've opened and allowed.
- Each item's title and its other text and number fields.
- Not searched: an app's own screen state, drafts and stats. Apps you haven't allowed.

The index is built each time you open search, from what's on your device. It is not sent anywhere.

## Phone and computer search (Spotlight)

On iPhone, iPad and the Mac app you can also find an app's items in Spotlight. It is **off** until you turn it on, for one app at a time:

1. Open the app, then its **⋯** menu and its settings.
2. Turn on **Find …'s items in this device's search**.

Turning it on puts each item's title and one detail into the system's search: **titles become visible there to anyone using the unlocked device**.

**A tap on a result opens the app, not the row.**

The entries are taken out when you turn the switch off, delete the item, clear the app's data, lock the app, take away its access or remove it, and when a restore or a sync removes items. A mode that hides the app, and locking Utopia to one other app, take them out while they last.

Never offered: locked apps, games, drafts and screen state, fields named like a password, code, PIN, key, token or card number, text that looks like a key or a sync or share link, and your connected accounts.

At most 1,000 items of one app (the newest) and 5,000 in all.

**Android:** search inside Utopia; the phone's own search finds only the apps. There is no switch there.

**Upgrading to 2.8.8:** earlier Mac apps put your apps' items into Spotlight without asking. They are removed at the first start of 2.8.8.

## Where it works

| Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- |
| Inside Utopia | Inside Utopia and Spotlight | Inside Utopia and Spotlight | Inside Utopia only |

## Limits

- Search finds list items. It doesn't search files, photos or an app's static text.
- A field with a secret under an ordinary name (a password typed into a note's text) can't be recognised. Don't turn the switch on for such an app.
- If the system refuses a change (for example, a full disk), Utopia tries again at its next change or start.
