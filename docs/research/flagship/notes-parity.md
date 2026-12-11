# Notes parity: Apple Notes and Google Keep

Apps: `apps/notes.utopia.json` (Notes, the Apple Notes rival) and `apps/notes-quick-pad.utopia.json` (Quick Pad, the Keep rival). Both now share one editor block (`RichText`), one drawing block (`Sketch`) and the same note links, folders, attachments and archive, so each is scored against both rivals.

Method: features from each rival's own pages (Apple Notes user guide, https://support.apple.com/guide/notes/welcome/mac; Google Keep, https://workspace.google.com/products/keep/), Dec 2026, filled from general knowledge where a page is silent (marked k). A row counts once per app. Marks (rival columns: ✓ = the rival has it): H = has it (checked in the app file and `test/richtext.test.tsx`), P = part of it (half a point), N = not yet. "Before" is the app file at the parent commit (git 4a89533). Shell features (sync, live sharing, undo and history) count for every app, as in `notes.md`.

## Checklist

| # | Feature | Apple Notes | Keep | Notes before | Notes now | Quick Pad before | Quick Pad now | How |
|---|---|---|---|---|---|---|---|---|
| 1 | Create, edit, delete notes | ✓ | ✓ | H | H | H | H | |
| 2 | Text styles from a toolbar (bold, italic, strikethrough, headings) | ✓ | ✓ | P (typed Markdown) | H | P | H | `RichText` toolbar |
| 3 | Bulleted and numbered lists that carry on with Return | ✓ | | P | H | P | H | `RichText` |
| 4 | Checklists ticked inside the note | ✓ | ✓ | P (separate list under the note) | H | P | H | `RichText` reading view, `tick` |
| 5 | Tables | ✓ | | H (Markdown) | H | H | H | Markdown |
| 6 | Web links | ✓ | ✓ | H (auto-linked) | H | H | H | plus the 🔗 button |
| 7 | Links between notes | ✓ | | N | H | N | H | `[[Title]]`, `open_link` |
| 8 | Backlinks ("Linked from") | | | N | H | N | H | `linksTo` |
| 9 | Folders | ✓ | | N (tags only) | H | N | H | `folder` field, `folders` chips |
| 10 | Folders inside folders | ✓ | | N | H | N | H | `Work/Projects`, `inFolder` |
| 11 | Smart folders (saved filters) | ✓ | | N | H | N | H | saved views (folder, tag, search) |
| 12 | Tags / labels | ✓ | ✓ | H | H | H | H | |
| 13 | Pin to top | ✓ | ✓ | H | H | H | H | |
| 14 | Note colours, filter by colour | | ✓ | N | H | N | H | `color`; Quick Pad filters by it |
| 15 | Archive | | ✓ | N | H | N | H | `archived`, `exclude` |
| 16 | Make a copy | ✓ | ✓ | N | H | N | H | `duplicate` |
| 17 | Search titles and text | ✓ | ✓ | H | H | H | H | |
| 18 | Search text in photos | ✓ | ✓ | N | P | N | P | text read with 🔍 goes into the note; plain photos aren't read |
| 19 | Several photos per note | ✓ | ✓ | P (one photo) | H | P | H | attachments list |
| 20 | Other files (PDF and more) | ✓ | | N | H | N | H | `pickFile`, shown with `Media` |
| 21 | Drawing / sketch | ✓ | ✓ | N | H | N | H | `Sketch` (colours, highlighter, undo) |
| 22 | Text from a photo (OCR) | ✓ (Live Text) | ✓ (Grab image text) | N | H | N | H | `ocr`: Vision on iPhone, iPad and Mac, ML Kit on Android, browser reader on web |
| 23 | Scan documents (crop to PDF) | ✓ | | N | P | N | P | photo plus text, no crop or PDF |
| 24 | Handwriting recognition | ✓ | | N | N | N | N | needs ink-to-text |
| 25 | Voice notes and transcription | ✓ | ✓ | P (dictation) | H | P | H | 🎙 Record keeps the audio; Dictate types |
| 26 | Reminders | | ✓ | H | H | H | H | |
| 27 | Lock a note | ✓ | | H (phones) | H | H | H | |
| 28 | Collaborate live | ✓ | ✓ | H (shell) | H | H | H | Share data live |
| 29 | Share and export (text, PDF) | ✓ | ✓ | H | H | H | H | |
| 30 | Recently deleted / undo | ✓ | ✓ | H (shell) | H | H | H | undo and history |
| 31 | Sync across devices, offline | ✓ | ✓ | H (shell) | H | H | H | |
| 32 | Quick capture and widgets | ✓ | ✓ | H | H | H | H | |
| 33 | AI help | ✓ | ✓ | H | H | H | H | summary / tidy |
| 34 | Gallery or grid view | ✓ | ✓ | N | N | N | N | needs a grid layout |

Not counted: Math Notes, collapsible sections and highlight colours (Apple Notes only, iOS 18), background images (Keep only), Wear OS app (tracked in the Android wear session).

## Score (34 rows)

| App | Before | Now |
|---|---|---|
| Notes | H 14, P 5 → 16.5 / 34 = 49% | H 30, P 2 → 31 / 34 = **91%** |
| Quick Pad | H 14, P 5 → 16.5 / 34 = 49% | H 30, P 2 → 31 / 34 = **91%** |

Against each rival on its own rows: Notes vs Apple Notes 30 rows, H 26, P 2 → 27 / 30 = 90%. Quick Pad vs Keep 23 rows, H 21, P 1 → 21.5 / 23 = 93%.

Row 8 (backlinks) is in neither rival; it counts in the 34-row score only.

Before, both were at about 45-49% (the brief's estimate and this table agree). `notes.md` scored 71% on a wider 10-rival set; that file is unchanged.

## Left

- Gallery / grid view: a grid layout for `List`.
- Handwriting to text: read a sketch (render it, then `ocr`).
- Document scanner: edge detection, crop and a multi-page PDF.
- Search inside every photo, not only those read with 🔍: run `ocr` when a photo is added, where the device can.

## Untested on devices

The iOS Vision and Android ML Kit modules (`modules/utopia-ocr`) and the Mac app's `ocr` op were not built or run here. The web build was checked in a browser (formatting, list carry-on, sketch, links and backlinks).
