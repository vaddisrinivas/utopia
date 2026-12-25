---
title: Writing, links and sketches
summary: Format text, tick checklists, link notes with [[ ]], file them in folders, draw, and read text from a photo.
---

# Writing, links and sketches

Notes, Quick Pad and any app with a text editor share one editor. What you write is kept as Markdown, so it syncs, searches and exports like the rest of your data.

## Format text

- The toolbar above the text: **B** bold, *I* italic, ~~S~~ strikethrough, H1 to H3 headings, ☑ checklist, • bullets, 1. numbers, ❝ quote, `</>` code, 🔗 link, `[[ ]]` link to a note.
- Select text first to format it. With nothing selected, the marks go around the cursor.
- A list carries on when you press Return. Press Return on an empty item to end the list.
- **Preview** shows the text as it reads. **Edit** goes back.

## Checklists

- Start a line with ☑ (or type `- [ ] `).
- Tick a box where you read the note. It saves at once.

## Put a database in a note

In **Notes**, a note can hold a database: rows you see as a table, a board or a list, with text above and below it.

- Type `/` and choose **Database**. It appears under the line you are on. Or tap **+ Database** under the text, which puts it at the end of the note.
- **New** adds a row. The tabs switch between Table, Board and List.
- Undo takes away a database that holds no rows yet. **Remove database** under it always does, and asks first when there are rows.
- It belongs to the note: it is copied, deleted and restored with it, and **Copy as Markdown** and **Export Markdown** write it as a table.

## Link notes

- Type `[[` and a note's title, then `]]`: `[[Q1 roadmap]]`. Tap the link to open that note. To show other words, write `[[Q1 roadmap|the plan]]`.
- A link to a title that doesn't exist yet starts a new note with that title.
- Each note lists the notes that link to it under **Linked from**.

## Folders, colours and pins

- Type a folder, such as `Work`. A `/` puts a folder inside another: `Work/Projects`. The folder chips on the first screen show a folder and every folder inside it.
- **＋ Save this view** keeps the folder, tag and search you have picked as a chip, like a smart folder. **✕** removes it.
- Pick a colour for a note. Quick Pad can show only the notes of one colour.
- Pin a note to keep it at the top. Tags (Notes) and labels (Quick Pad) still work as before.
- **🗄 Archive** on a note hides it from the lists. Tick **🗄 Archive** on the first screen to see archived notes. **⧉ Copy** makes a copy.

## Attachments, sketches and text from a photo

- **📷 Add photo** and **📎 File** add photos and files to a note. **🎙 Record** starts a voice note; tap **⏹ Stop** to keep it. **Remove** takes one off. Closing the file or photo window without choosing keeps what was there.
- **Sketch**: draw with a finger, pen or mouse. Pick a colour or the highlighter. **↶** undoes the last stroke; **Clear** starts again.
- **🔍 Text from photo**: take or pick a photo, and its text is added to the note, so search finds it. It is read on your device: Apple Vision on iPhone, iPad and Mac, ML Kit on Android, and the browser's own reader in Chrome where it has one. Nothing is sent anywhere.

## What works where

| Feature | Web | Mac app | iPhone / iPad | Android |
| --- | --- | --- | --- | --- |
| Toolbar, checklists, links, folders | Yes | Yes | Yes | Yes |
| Sketch | Yes (mouse or pen) | Yes | Yes | Yes |
| Text from photo | Chrome with the text reader turned on; else no | Yes | Yes | Yes (Google Play services) |

## For app makers

Two components any app can use: `RichText` (a Markdown field with the toolbar; `mode: "view"` reads it with boxes to tick and `[[links]]` to tap) and `Sketch` (a drawing kept as text). Functions: `linksTo` (backlinks), `folders` and `inFolder` (folders inside folders), `exclude` (the rows a filter leaves out, such as archived ones). See [Components](../reference/components.md).
