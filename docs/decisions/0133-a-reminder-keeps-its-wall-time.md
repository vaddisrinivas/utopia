# ADR 0133: A repeating reminder keeps its wall-clock time

- Status: Accepted by the front desk 2026-12-22
- Date: 2026-12-22

## Context
A reminder was stored as an instant, and each repeat took its hour from that instant in whatever zone the device was in. A daily 09:00 set in India rang at 21:30 in Chicago. A person must not miss medicine because they travel.

## Decision
- A repeating reminder means "this time on the clock, wherever I am". It keeps one extra, optional, per-device field: `wall` = `{ start, next, zone?, in }` (local date-times without a zone, the tied zone if any, and the zone the OS triggers were last set in). `start` and `at` stay written as instants.
- An app ties a reminder to one zone only by saying so in its JSON: `{"native": "notify", "args": { ..., "zone": "Asia/Kolkata" }}`. A tied repeat is handed to the OS date by date, because a repeating OS trigger only knows the device's clock.
- The list is read in the current zone each time; when the zone differs from `in`, the OS triggers are cancelled and set again.
- A reminder stored before this has no `wall` and behaves as before: the zone it was set in is unknown, and guessing could move it wrongly.
- A zone name nobody knows is refused when the reminder is made. A stored entry that cannot be converted keeps its stored instants, is written back as it was, and never affects the others.
- A one-time reminder stays an instant: `inSeconds` and snooze are durations, and a full date-time may name a moment (a meeting, a flight), which the call cannot tell apart. With `zone`, its `at` is read on that zone's clock.

## Why
The plain meaning of "09:00 every day" is the clock the person is looking at.

## Alternatives considered
- Keep instants and ask on arrival: a question nobody answers in time.
- Store only the zone it was set in: does not say which of the two meanings was wanted.

## Consequences
- A time that has already passed where the person lands goes to the inbox on the next open; the OS does not ring for it.
- The change is seen when the app is opened, returned to, or woken in the background; until then the OS keeps what it was given.
- An older Utopia ignores `wall` and reads the instants. If it moves a repeat on and the device is later updated, the stored `next` is behind: that occurrence can show in the inbox a second time.
- Forward compatible only: nothing old is rewritten.
