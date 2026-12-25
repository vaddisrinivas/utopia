# ADR 0159: One calendar for everything that repeats

- Status: Accepted by the front desk 2026-12-23
- Date: 2026-12-22
- Related: ADR 0133, ADR 0134

## Context
Six places worked out "the next time": reminders, an app's schedule, agents, the automatic backup, `nextDate` and the month step of Notion formulas. They disagreed. A monthly agent ran every 30 days. An hourly agent skipped an hour when the check came a few seconds early. A Notion formula put 31 January plus a month on 3 March. A weekday series could give a date before its first one.

## Decision
`packages/util/recur.ts` is the only place that steps a date or says when a repeat is due. It counts on the clock, clamps a month to its last day, and turns the clock time into a moment last. Callers pass what is their own: a reminder its zone and lead time, an agent and the backup how much early is still on time.

## Why
A date rule fixed in one place is fixed everywhere, and the daylight-saving tests hold for all of them.

## Alternatives considered
- The `rrule` library, which the calendar blocks use for imported rules: it is not in the start-up code, and it skips a month without a 31st where Utopia uses the last day.
- Leaving the copies and fixing each: the next rule would be written six times again.

## Consequences
- Nothing stored changes: schedules, reminders, agents and the backup plan are read as before.
- Formulas that step months from the 29th to the 31st, and weekday series asked about before their start, give other (correct) dates than before.
- An imported rule is still expanded by `rrule` in `packages/blocks/calendar.ts`.
