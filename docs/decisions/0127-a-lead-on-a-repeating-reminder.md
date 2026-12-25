# ADR 0127: `before` on a repeating reminder

- Status: Accepted by the front desk 2026-12-22, under the owner's delegation
- Date: 2026-12-22

## Context
"Remind me a day before" on a monthly event was stored as the early time plus "monthly", so it drifted (the 30th instead of the month's end). A first fix (02e423fdf) scheduled one time only and was undone (72f3a8ddd): later months rang only if the app ran again.

## Decision
`{"native": "notify"}` takes an optional `before` (seconds). `at` stays the early time. With a month, year or weekday repeat, the event is `at + before`, the repeat counts from the event, and each time is `before` ahead of it (whole days on the calendar). Such a reminder is scheduled as dated times (the OS holds up to 64), refilled by the background wake from the stored reminder; the app need not run.

## Compatibility
Additive. An older Utopia ignores `before` and behaves as it does today (early time, repeated). The reminder list is per device, never synced; `before` is one new optional field in it.

## Consequences
A repeating lead uses several of the 64 slots instead of one trigger. A device that never wakes Utopia for longer than the slots cover (up to 64 months, fewer with many reminders) stops until it is opened.
