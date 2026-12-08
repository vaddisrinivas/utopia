---
title: Importing Your Data
summary: Bring notes, tasks and spreadsheets from Notion, Todoist, Google Keep, Apple Notes or any CSV into your apps.
---

# Importing Your Data

Importing copies data from another app's export file into a list in one of your apps. You see a preview first. Utopia keeps a copy of the old data in History, so you can undo it.

Everything happens on your device. Utopia reads the file you pick and nothing is uploaded.

## Import a file

1. Export your data from the other app (see the list below).
2. Open **Settings → Data → Import**.
3. Tap where the data came from.
4. Pick the file.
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
| Plain CSV | Any CSV whose first row is column names | The catch-all for spreadsheets and other apps. |

## How fields are matched

Utopia reads each row and matches it to the list's fields by name. It understands common names, so "name", "task" or "subject" can all land in a title field. It also matches things like "notes", "due", "done", "priority", "url" and "labels" to similar field names.

- Each source column goes to at most one field.
- Columns with no matching field are skipped. The preview lists them.
- Empty cells leave the field unset.
- Every row gets a new id.

If nothing matches, rename the columns in the file to match the list's field names, then try again.

## Import or export a CSV for one app

Each app also has this in its own menu:

- **Import CSV** adds rows from a CSV. Columns match fields by header name, any case.
- **Export a list as CSV** saves one list as a file.

It works like the steps above, with a preview and an **Append** or **Replace** choice. If an app has only one list, it picks it for you.

If no column matches, the message tells you the field names it expected.

## Undo

Every import saves the app's earlier data to History first, labelled "Before an import" (or "Before a CSV import"). Open the app's menu → **History** to bring it back. See [Backup and data](data-backup.md).

## Where it works

| Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- |
| Yes | Yes | Yes | Yes |

On every platform you pick a file with the system file picker. A file from another app may need saving to Files or Downloads first.

## Limits

- Files only. There is no live connection to Notion or Todoist here. For that, see [Connectors](connectors.md).
- Apple Notes imports one note per file.
- Rows go into lists that the target app already has. An app with no lists can't receive anything.
