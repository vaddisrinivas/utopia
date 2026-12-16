# ADR 0073: Notion-compatible data at the edges, A2UI for UI, spec 3 inside

- Status: Accepted (owner, 2026-12-15: "ok go for it then just copy one notion template per those 10 categories")
- Date: 2026-12-15

## Context

The 10 core apps (Notes, Tasks, Calendar, Contacts, Money, Habits, Fitness, Food, Journal, My Day) are all documents plus typed databases with views. The owner wants them both A2UI and Notion compliant, without Notion limiting the wider platform (offline CRDT sync, actions, logic, devices, immersive, games).

## Decision

1. **Inside stays spec 3** (ADR 0067) rendered through A2UI. Notion is compatible, not the base.
2. **Data and documents use Notion API shapes exactly** where they overlap: database property schemas and values (title, rich_text, number, select, multi_select, status, date, people, files, checkbox, url, email, phone_number, formula, relation, rollup, created_time, last_edited_time) and block JSON for page content.
3. **A2UI data model = those Notion objects.** A2UI bindings point into them by path. A Notion block tree maps one fixed way to an A2UI flat component list (block id = component id). Text, CheckBox, Image, Divider, Row/Column and List come from the basic catalog. Toggle, callout, quote, code, equation and `RichText` (Notion `rich_text` verbatim) are our catalog components.
4. **Views** (table, board, calendar, gallery, list, timeline, chart) are catalog components bound to a database. **An app or one of its views can be embedded as a component** (linked database / synced block).
5. **Catalog id** `https://apps.thetechcruise.com/contracts/a2ui/notion/v1/catalog.json` (under the contracts site, next to the app file schema). Spec 3 components may carry `notion` (the block minus its children, verbatim), `childrenIn` (`block` or `payload`: where the children sat) and `variant` (a style the catalog names).
6. **One versioned converter**: a Notion export ↔ a set of Utopia apps. A Notion API change touches only the converter.
7. **What Notion lacks** (timers, scan, streaks, bank import, reminders, CalDAV/CardDAV) are ordinary Utopia actions and tools.

7. **The Notion family — Notes and the Workspace templates, and only those — feels like Notion 1:1** (owner, 2026-12-15: "only notes needs to look like notion and thats the notion family"; every other app keeps its own design, Money and Food being the bar): same interactions for editing, viewing and scrolling — block editor with slash menu, drag handles, keyboard shortcuts and markdown shortcuts, inline and full-page databases, view tabs, property editing, side peek, mentions/backlinks, smooth long-page scrolling. The look is our own token set ("Paper" look: same calm, minimal layout), never Notion's name, logo, icons or illustrations.

8. **Notes is the Notion app** (owner, 2026-12-15: "notes = NOTION anything inside notion happens inside Notes"): pages, sub-pages, databases and their views, templates, Notion import and export all live inside Notes — one app with a page tree, not separate apps on the home screen. An imported Notion database is a database page in Notes; the Workspace templates are Notes templates ("new page from template"); old aliased app ids open as their page in Notes. Existing notes migrate losslessly (their text becomes the page body).

## Why

One format inside keeps one renderer and the thin shell. Notion shapes where they overlap let Notion users move in losslessly and are shapes AI already knows; A2UI keeps every screen renderable by any A2UI client.

## Alternatives considered

- Notion JSON as the core model: no offline CRDT, actions, devices or immersive; bulky on phones; we would chase every Notion API change.
- A separate block engine beside spec 3: two renderers and two formats.

## Consequences

- F1 checks every screen against the A2UI schema, and checks Notion → Utopia → Notion is byte-equal on API samples.
- L31: mapping, `RichText`, views, embedding. L32: converter + compliance tests. L33: the 10 apps, one Notion-template family. L34: demos and polish.
- No core change: the renderer already speaks A2UI. Spec additions (property types, `blocks`, embed) go through the contract-amendment step.
