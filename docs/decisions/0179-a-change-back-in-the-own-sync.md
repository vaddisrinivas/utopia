# ADR 0179: a change put back is still a change in a person's own sync

- Status: Accepted (the owner delegated the decision on 26 December 2026)
- Date: 2026-12-27
- Related: ADR 0022 (no data loss), ADR 0176 (the same in a shared app)

## Context

Two devices of one person make the same change (a text, a tick, an entry deleted, an app removed) and one puts it back before its next round. Its value equals what was last synced, so the round sees no edit, and the other device's change replaces it with no question.

## Decision

`utopia:wat`, the device's own list of edit times, holds more kinds of entry until a round took them along: `~<app>`, the cells of an app's data put back to what was last synced, and `+<app>`, when its person removed the app or put it back. A round counts both as edits of that time. A sync that applies another device's removal notes nothing. An app removed and put back before any round was never away: counting every line as an edit would take the place of what others typed. It is noted as `-<app>` instead, for as long as another device's removal can still come in (180 days): when an older one does, the app and the lines that very removal took come back, and nothing else counts as an edit. A list of put-back cells that grows too long becomes one time for the whole app.

A text typed before another device wrote the very text it was typed over is asked about: it stays, and it no longer passes for typed over that later text. Not when the whole entry or app got its times at once, as when a lock is turned off: then nobody typed it. The `id` of the entry tells, or, outside of an entry, every other `id` and the app's `$version`. An app with neither still asks.

The base a device keeps of a share (`utopia:shareBase:<app>`) also holds `saw`: each writer's newest edit in what the share last brought. The very text an edit was typed over is asked about only when it is newer than that. A base without `saw`, from 2.8.8 or before, goes by the clocks alone until the next round.

## Why

It is the missing fact, noted where every save and removal passes, in a list that is pruned already. The merge rules then keep or ask as for any other edit.

## Alternatives considered

- A key of its own per app, as for shares: one more thing to end with the app, the lock and the sync.
- Restoring only the app's file when it is put back: its data would stay deleted.

## Consequences

Kept: the wire and sync format. The entries and `saw` are never sent, and 2.8.8 skips them (an app id begins with none of these signs). A locked app keeps no cell names. An app whose removal was already sent is sent again whole when it is put back, so an edit made to it elsewhere at the same time can be asked about. Where two devices' clocks differ, a question can come where none was needed.

Cured with it: what ADR 0176 lists as not fixed (`test/back-forth.test.ts` seed 2), and an app removed, put back and removed again while another device is away (seed 9).
