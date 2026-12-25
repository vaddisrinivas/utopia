# ADR 0162: A save announces itself

- Status: Accepted by the front desk 2026-12-23
- Date: 2026-12-22
- Related: ADR 0119

## Context
Three lists of listeners sat beside the library: after a save, after a sync, after an app was installed or removed. A fourth, `told`, had to be called by whoever saved an app's data from outside its screen. Schedules and rules called it. Bringing back a version from History, taking back the assistant's change and data from the watch did not, so an open app went on showing what was no longer stored.

## Decision
The library has one event, `library.onChange`, sent by the store itself: `save` with the app and its data before and after, `sync` for what came from another device or tab, `list` when an app is installed, updated or removed. `onSave` and `onSynced` are that event, filtered. `told` and `onRan` are gone.

An open app starts again from a save that is not its own and that differs from what it holds.

## Why
A writer cannot forget what it does not have to do.

## Alternatives considered
- Adding the missing `told` calls: the next writer would forget again.
- Removing `onSave` and `onSynced`: the app's frozen start-up files use them, and they are names for one event, not other events.

## Consequences
- `tell` in `packages/util/changes.ts` stays: it says "draw again" for things that are not library data, such as the camera's permission or a page's own note. `onHome` likewise is about the arrangement of Home.
- Nothing stored changes.
