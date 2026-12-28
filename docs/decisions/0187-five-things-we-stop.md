# ADR 0187: five things we stop

- Status: Accepted by the owner 2026-12-27
- Date: 2026-12-27
- Related: ADR 0027 (thirty apps; its number no longer holds), ADR 0054 (Tauri), ADR 0007 (the Mac app), ADR 0073 (Notion), ADR 0015 and 0152 (releases), ADR 0033, 0035, 0049, 0057 and 0074 (watch, car, AR)

## Context
Most work of the last weeks went into things few people use: 961 app files, most of them near-copies, each walked by every test; views for AR, watch and car; two desktop shells; a copy of Notion; a long release path. The owner decided what stops.

## Decision
1. **Apps: a kept list, and the rest.** `packages/device/curated.json` names the kept apps, each with its reason: the best app of every family, and every app that is the only or clearest one to use a part of Utopia. Goldens, drawing every screen, and crawls walk these and `apps/system`; the cheap checks (format, schema, opening without a screen, forms, conversions) still read every app, because they guard the code all apps share. The rest stay as they are: installed ones work and update, Discover lists them under "More apps, not tested", and a search finds them after the kept ones. `test/kept.test.ts` fails when an app uses something no kept app uses. What the product checks when a person installs or opens an app holds for every app, and so do the checks of all files (secrets, brand, licences, valid files).
2. **AR, watch and car get fixes, nothing new,** until people use them.
3. **One desktop app per system.** The Mac has `desktop/mac` (Swift), Windows and Linux have `desktop/tauri`. No Tauri app for the Mac was ever released (every release from 1.0.0 to 2.8.8 carries only the Swift DMG or none), so nobody has to move.
4. **Nothing more is copied from Notion.** A person brings their pages in through the ZIP importer ([ADR 0177](0177-notion-is-one-kind-of-file-not-our-own-importer.md)). Notion's own code here (connection, formulas, linked views) goes once a real export was imported that way and compared; until then it gets fixes only.
5. **One short release path.** No new release step, gate or script; the present ones are cut down to one path.

## Why
Each of the five costs time on every change and keeps producing bugs, and none is what a person comes for. Cover that nobody relies on is paid for in every test run.

## Alternatives considered
1. Delete the other apps: people have them, with data in them.
2. Test a random part of the rest: it finds faults nobody will fix, and differs from run to run.
3. Tauri on the Mac too: see ADR 0054; it would lose the calendar, contacts, Keychain and Spotlight parts of the Swift app.

## Consequences
- A fault in an app outside the list that shows only when it is drawn or used is found by a person, not by a test. The app's page in Discover says it is not tested; the one box, a link to `/app/<id>` and a pack get it without that note.
- An app that is the first to use a new part of Utopia joins the list in the same change.
- A new AR, watch or car feature, a second desktop app for a system, or a new Notion feature needs a new record.
- No stored or exchanged format changes.
