---
title: Importing Your Data
summary: Bring notes, tasks, flashcards, workouts and spreadsheets from Notion, Todoist, Google Keep, Apple Notes, Anki, Evernote, Things, TickTick, Garmin or any CSV into your apps, and bank statements into your budget.
---

# Importing Your Data

Importing copies data from another app's export file into a list in one of your apps. You see a preview first. Utopia keeps a copy of the old data in History, so you can undo it.

Everything happens on your device. Utopia reads the file you pick and nothing is uploaded.

## Import a file

1. Export your data from the other app (see the list below).
2. Open **Settings → Import**.
3. Tap **Pick a file** and choose it. Utopia reads from the file which app it is from. If it can't tell, tap the app in the list; you don't pick the file again.
4. Or tap the app it is from first, then pick the file.
5. Choose the app that receives it. Search by name if you have many.
6. If the app has more than one list, choose the list. With only one, it is picked for you.
7. Check the preview. It shows which fields matched, which were skipped, and the first four rows.
8. Tap **Append** to add the rows, or **Replace** to swap out everything in the list.

**Replace** asks again ("Replace everything in the list?") and notes that History keeps a copy and Undo brings it back. **Pick another list** goes back a step. **Start over** clears your choices.

If a file has nothing to import, you get "That file had nothing to import."

## What it can import

| Source | What to export | Notes |
| --- | --- | --- |
| Notion | A database as CSV (one row per record), or one page as Markdown | A page becomes one row. The first heading is its title. |
| Todoist | A backup or template as CSV, or a Sync API export as JSON | Projects and labels in JSON are ignored. |
| Google Keep | A note, or a list of notes, from Google Takeout as JSON | Checklists become `[ ]` and `[x]` lines. |
| Apple Notes | One note saved as plain text or HTML | Apple Notes has no export, so you save each note as a file. One note per import. |
| Anki (.apkg) | A deck: File, Export, Anki Deck Package, with “Support older Anki versions” ticked | One row per card: question, answer, deck, tags and how well you know it (due date, stability, difficulty, reviews, lapses), so spaced repetition carries on. Pictures and sounds come along as files. |
| Evernote (.enex) | A notebook or notes, File, Export as ENEX | Body as Markdown (to-dos become `- [ ]`), tags, dates, source link and attachments as files. |
| Garmin / Strava (.tcx) | A workout as TCX | Sport, start, minutes, kilometres, calories, heart rate, laps and the route. |
| Things 3 | To-dos as JSON (the Things URL-scheme shape, or a `things:///json?data=` link) | To-dos, projects and areas, checklists, due (deadline) and scheduled (when), tags. |
| TickTick | Backup as CSV | List, tags, priority, repeat, checklist items, done, parent task. |
| Plain CSV | Any CSV whose first row is column names | The catch-all for spreadsheets and other apps. |

## How fields are matched

Utopia reads each row and matches it to the list's fields by name. It understands common names, so "name", "task" or "subject" can all land in a title field. It also matches things like "notes", "due", "done", "priority", "url" and "labels" to similar field names.

- Each source column goes to at most one field.
- Columns with no matching field are skipped. The preview lists them.
- Empty cells leave the field unset.
- A file that gives each item its own id (an Anki card, a Things to-do, a TickTick task) keeps it: importing the file again updates those items in place and adds nothing. Anything else gets a new id.
- What the file says that the list has no field for is kept with the item, in `$raw`. There, a name that is empty, `__proto__` or NUL+`o` is renamed (`(no name)`, `_proto_`, `o`), because sync would lose it.

If nothing matches, rename the columns in the file to match the list's field names, then try again.

## Import or export a CSV for one app

Each app also has this in its own menu:

- **Import CSV** adds rows from a CSV. Columns match fields by header name, any case.
- **Export a list as CSV** saves one list as a file.

It works like the steps above, with a preview and an **Append** or **Replace** choice. If an app has only one list, it picks it for you.

If no column matches, the message tells you the field names it expected.

## Bank statements (Money and Envelope budget)

Money and Envelope budget import statements from your bank's website: CSV, OFX, QFX (Quicken's OFX) or QIF. There is no live link to your bank; you download the file and pick it. The file is read on your device and nothing is uploaded. Account numbers in OFX files are never read.

1. Open the app and tap **🏦 Import**.
2. Tap **📄 Pick a file**.
3. For a CSV, pick your bank's layout, or leave **Guess from the columns**. For American Express, pick its layout before you import: its file writes charges as positive numbers, and the guess never turns signs. If the preview looks wrong, pick the **Date**, **Payee** and **Amount** columns (or **Money out** and **Money in** when the bank uses two columns). Tick **Spending shows as positive in this file** for banks that write charges as positive numbers. Pick how dates look if the guess is wrong.
4. Pick the account the lines belong to.
5. Check the preview. Each line shows its category and **New** or **Already here**.
6. To reuse these columns next time, type a name under **Save these columns as a bank**. Saved banks are listed at the top; tap one to use it.
7. Tap **Import**.

What happens to each line:

- Money out becomes spending; money in becomes income; transfers (lines that say transfer, card payment or autopay) go to the transfers list, not your budget.
- A line already in the app is skipped: the same bank id, or the same amount within 3 days of one you typed by hand. Importing an overlapping file again is safe.
- CSV and QIF files have no bank ids, so two real payments of the same amount within 3 days can count as one when they come in separate files. Look at the lines marked **Already here** before you import, and add a missing one by hand.
- The category is a rule's, else the one you last used for that payee. Changing a category on an entry adds a rule for its payee, so the next import gets it right. **🏷️ Rules** lists them; a rule can also rename a payee.
- A QIF line split across categories becomes one entry per category.
- Imported lines are marked cleared.

Other budget tools in both apps:

- **✂️ Split** on an entry moves part of it to another category or envelope.
- **↔️ Move** on Net worth moves money between accounts (paying a card lowers what you owe), or budget between categories or envelopes.
- **Reconcile** on an account: enter the statement balance. Its lines are marked cleared and any difference is logged as an adjustment.
- A bill with **Log it by itself on its day** is logged as spending on its due day each month, by itself.
- Unspent budget rolls into the next month ("rolled over · available").
- **📊 Reports**: spending by category, by month, income, income less spending, net worth over six months, and age of money.
- A goal with a date says how much to put aside each month.
- To budget with your household, use the app's menu → **Share data live**. See [Sharing](sharing.md).

## More formats, in and out

One registry (`packages/runtime/formats/formats.ts`) reads and writes the files other apps use: vCard (`.vcf`), iCalendar (`.ics`), GPX, FIT, Markdown with front matter (Obsidian, Bear), Trello and Linear JSON, Anki text, Goodreads and Letterboxd CSV, and schema.org Recipe (JSON-LD, or a web page that holds it). The readable ones are in Settings → Import. An app uses them with two functions: `readFile(format, text)` gives rows to `add` to a list, and `writeFile(format, list)` gives the file's text (base64 for FIT, which is binary). `fileFormats` lists the ids as picker options. FIT is read and written as one track (position, altitude, time); Markdown keeps one note per document, several joined by a form-feed line.

## Undo

Every import saves the app's earlier data to History first, labelled "Before an import" (or "Before a CSV import"). Open the app's menu → **History** to bring it back. See [Backup and data](data-backup.md).

## Where it works

| Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- |
| Yes | Yes | Yes | Yes |

On every platform you pick a file with the system file picker. A file from another app may need saving to Files or Downloads first.

## Limits

- Files only here (Notion also has its own screen, Settings > Notion, below). There is no live connection to Todoist here. For that, see [Connectors](connectors.md).
- Apple Notes imports one note per file.
- Rows go into lists that the target app already has. An app with no lists can't receive anything.

## Notion, live (Settings > Notion)

- **Paste a link.** Notion's official API can't read a public page without an integration token or a sign-in, so Utopia says so and offers the other two ways.
- **Paste an integration token** (notion.so/my-integrations; share the pages with it). Tick pages and databases, then Import: each database becomes an app with its views, loose pages become one app of pages.
- **Sign in with Notion** needs your own public integration: paste its client id (and secret) in the same screen. Nothing is built in.
- **Export Notion JSON** turns any app's lists into Notion API JSON. **Export to Notion** makes new pages under a page you tick; it never changes an existing page, is safe to run again after an interruption, and shows the links. Notion's API cannot create status properties (they arrive as select) or Notion-hosted files.
- Notion's API does not allow browsers, so this works in the phone and desktop apps.
