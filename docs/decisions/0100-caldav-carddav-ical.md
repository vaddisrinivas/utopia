# ADR 0100: CalDAV, CardDAV and iCal reuse what exists; CardDAV is a connector, not a block

- Status: Proposed (golden-alpha lane R27A; owner away)
- Date: 2026-12-20

## Context

iCalendar and vCard files already read and write through `packages/runtime/formats/formats.ts` (ical-js), calendar sync with CalDAV, Google and .ics lives in `packages/blocks/calendar.ts`, and a connector op can use method `PROPFIND` (`packages/spec/src/parts.ts`, `packages/runtime/connector.ts`). docs/guide/calendars.md documents CalDAV both ways. No CardDAV exists.

## Options

1. A new CardDAV block mirroring calendar.ts sync.
2. CardDAV as a connector (PROPFIND/REPORT ops, text body) whose vCards go through the existing `vcard` format.
3. Nothing.

## Decision

Option 2. No iCal or CalDAV change. CardDAV needs no engine code: a connector JSON plus `readFile("vcard", text)`; a contacts app owns the merge. The decision is recorded so the long-tail item BK-062 stops being "unscheduled".

## Consequences

- Zero new LOC in this ADR; a CardDAV connector entry is data, owed by the contacts app lane.
- Write-back to CardDAV servers is not promised: servers differ in file naming, as for CalDAV (docs/guide/calendars.md).
- Backward compatible: nothing existing changes.
