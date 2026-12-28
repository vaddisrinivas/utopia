# ADR 0188: one gate for what leaves an app's own screen

- Status: Accepted
- Date: 2026-12-27

## Context

An app's content may be kept back for four reasons: the app is locked, one entry in it is locked, the app is closed to AI, or a managed workspace brought it. Reminders, widgets, the watch, the car, search, the AI's tools, files, embeds, the phone's calendar and shortcuts each checked some of the four in their own words, and each leaked separately where one was forgotten.

## Decision

`mayShow(app, place, row?)` in `packages/runtime/shut.ts` answers whether an app, or one row of it, may be shown at a place now. `showData` gives an app's data as that place may have it, and `outside(place, f)` applies the same answer to all that `f` reads.

| Place | Kept back |
|---|---|
| `here`: another screen of Utopia | a shut app |
| `app:<id>`: another app, an embed | a shut app; a managed app, for one outside its workspace |
| `sent`: a file, link or public page | a shut app |
| `ai`: a model or an outside agent | a shut app; one closed to AI |
| `car`: a screen of this device outside Utopia | a locked app, also while it is open |
| `kept`: a notification, widget, phone search, phone calendar, the watch | a locked app, also while it is open; a managed app |

- A row the person locked is kept back at every place, and so is the app's screen state (`ui`, `view`, `draft`), where an opened row's text lies.
- `locked: true` on a row is a lock only in an app that asks for the device's check (the `unlock` native): without it nobody could open the row again. In any other app it is a plain field, such as a door's. Once such an app was here, its rows stay locked under any file that takes its id or its data (the key `rowLock`, on this device).
- What was sent without its locked rows never deletes them: taking it back with Replace keeps them (`keepLocked`), unless the file has a row with that id.
- An app that isn't installed, or a place the gate doesn't know, gets no. Until the AI rules are loaded, `ai` gets no.
- The gate asks the rules that were there (the lock, the app's own lock, `mayOpen`, `workOf`, `aiClosed`). It adds none.
- `test/gate-places.test.ts` fails when a file reads app data, has a way out and doesn't ask the gate. Exceptions are listed there with a reason.

## Why

A copy outside Utopia stays when the app locks again, so being open at that moment is no reason to hand it over. What the person sends off themselves, from an open app, is their choice.

## Alternatives considered

- Filter in `library.data`: the app's own screen, sync and backup read there too, and a save of filtered data would delete the locked rows.
- Fix each place as it is found: that is how the leaks came one by one.

## Consequences

- A CSV file, a ZIP, a link with data, a public page and a Notion file no longer hold locked entries. Each says so, but for the public page.
- A rule is no longer started by a locked entry. What a rule notifies or says of a locked app, or after running one's action, is the app's name.
- A rule that sends a locked app's content to an outside service goes on, since people have such rules, but only while the app is open. Its own screen says what it sends and where.
- Another app sees a locked entry leave a shared list, and come back when it is unlocked.
- A locked app's data no longer goes to the watch. What was added on the watch still comes back.
- What the watch had before an app was locked stays on it: emptying it there would count as deleting. Locked rows of an app that is not locked still go to the watch: it runs the app itself, and a row left out would count as deleted.
- Known and open: a reminder set before its entry was locked keeps its title in the system; a rule's delayed step still uses an item locked meanwhile; rows in a list inside an object are neither held back nor kept; a device that first gets the app after such a replacement knows of no lock.
- Nothing saved or synced changes its form.
