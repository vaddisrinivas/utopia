# ADR 0183: an iPhone's live status is kept with its own id

- Status: Accepted
- Date: 2026-12-27
- Related: ADR 0172 (what the system keeps outside Utopia)

## Context
After Utopia restarts, a live status on an iPhone's lock screen can't be told from another, so an update showed a second one and an end left the first.

## Decision
`utopia:live:<app>`, which stays on the device, keeps `act` next to each live status: the id the iPhone gave it. An update or an end after a restart looks for that one among those still running.

## Why
The id is the only thing the system gives back for a running one.

## Alternatives considered
- Ending all that are found and showing them anew: a status the person swiped away would come back.
- An id of our own in the status: the system doesn't hand its content back.

## Consequences
- The field is optional. 2.8.8 ignores it and drops it at its next write; an entry without it works as before.
- Test: `test/live-status.test.ts`.
