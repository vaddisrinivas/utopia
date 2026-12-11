# Flagship research: Notes

Apps: `apps/notes.utopia.json` (pages with tags, pin, Markdown, templates, checklist, photo, reminder, lock, AI summary, PDF, dictate, read aloud, share), `apps/notes-quick-pad.utopia.json` (Keep-style quick notes with labels, pin, templates, checklist, photo, reminder, lock, AI tidy, Markdown preview, dictate, PDF, share).

Method: the rivals are the ones first picked from roundups (git 7199ea6); each was re-checked on its own store page or site (one source each, Dec 2026). A feature counts for a rival when that page shows it; where the page was silent, general knowledge filled the gap (Joplin, Simplenote and parts of Notion and Obsidian rest mostly on that). Marks: Has / Can (doable with today's blocks) / Needs (new block). Shell features (sync, CSV export, offline) count as Has for every app.

## Rivals
| # | Rival | Platforms | Source |
|---|---|---|---|
| 1 | Notion | iOS, Android, web, desktop | https://apps.apple.com/us/app/notion-notes-tasks-ai/id1232780281 |
| 2 | Evernote | iOS, Android, web, desktop | https://apps.apple.com/us/app/evernote-notes-organizer/id281796108 |
| 3 | Microsoft OneNote | iOS, Android, web, desktop | https://apps.apple.com/us/app/microsoft-onenote/id410395246 |
| 4 | Obsidian | iOS, Android, desktop | https://obsidian.md |
| 5 | Apple Notes | iOS, web, Mac | https://support.apple.com/guide/notes/welcome/mac |
| 6 | Goodnotes | iOS, Android, web, desktop | https://apps.apple.com/us/app/goodnotes-ai-notes-docs/id1444383602 |
| 7 | Google Keep | Android, iOS, web | https://workspace.google.com/products/keep/ |
| 8 | Bear | iOS, Mac | https://bear.app |
| 9 | Simplenote | iOS, Android, web, desktop | https://simplenote.com |
| 10 | Joplin | iOS, Android, desktop | https://joplinapp.org |

## Features (3+ rivals)
| Feature | # | Rivals | notes | quick-pad | Block |
|---|---|---|---|---|---|
| Sync across devices | 10 | all | Has (shell) | Has (shell) | |
| Search | 10 | all | Has | Has | |
| Tags / folders | 10 | all | Has (tags) | Has (labels) | |
| Checklists in a note | 10 | all | Has | Has | |
| Export / share | 10 | all | Has (share, PDF, CSV) | Has (share, PDF, CSV) | |
| Rich text / Markdown | 9 | all but 7 | Has (Markdown) | Has (Markdown preview) | |
| Images / attachments | 9 | all but 9 | Has (photo) | Has (photo) | |
| Links between notes | 9 | all but 7 | Has ([[links]], backlinks) | Has (same) | |
| Voice / audio | 8 | 1,2,3,4,5,6,7,10 | Has (dictate) | Has (dictate) | |
| Collaboration | 8 | 1,2,3,5,6,7,9,10 | Needs | Needs | Shared spaces |
| Handwriting / drawing | 7 | 2,3,5,6,7,8,10 | Has (Sketch) | Has (Sketch) | |
| Pin to top | 6 | 2,4,5,7,8,9 | Has | Has | |
| Templates | 6 | 1,2,3,4,6,10 | Has | Has | |
| Note lock | 5 | 3,5,6,8,9 | Has (unlock; phones only) | Has (unlock; phones only) | |
| Reminders | 4 | 1,2,7,10 | Has (notify) | Has (notify) | |
| AI assistant | 4 | 1,2,3,6 | Has (summary) | Has (tidy) | |
| Scan documents / OCR search | 4 | 2,3,5,8 | Has (text from photo, on device) | Has (same) | |
| Meeting transcription | 4 | 1,2,3,6 | Needs | Needs | Audio recording + transcription |
| Web clipper | 3 | 1,2,10 | Needs | Needs | Share target / web clipper |
| Offline use | 3 | 2,4,7 | Has (shell) | Has (shell) | |
| Open / plain-text files | 3 | 4,9,10 | Has (Markdown text, CSV export) | Has (same) | |

Not counted: plugins and integrations (1,3,4,10); in Utopia, apps extend each other through `shares`/`uses` instead.

## Coverage (21 common)
- Before (old 15-row table): notes Has 8/15 = 53%, reachable 73%; quick-pad Has 4/15 = 27%, reachable 73%.
- Earlier (before the RichText and Sketch blocks): both Has 15/21 = 71%.
- notes: Has 18/21 = 86%; Needs 3.
- notes-quick-pad: Has 18/21 = 86%; Needs 3.
- Needs: Shared spaces, Audio recording + transcription (meetings), Share target / web clipper.
- Against Apple Notes and Google Keep feature by feature: `flagship/notes-parity.md` (91% each).
