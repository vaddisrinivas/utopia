# ADR 0134: A week starts where the person says

- Status: Accepted by the front desk 2026-12-22
- Date: 2026-12-22

## Context
`startOf(unit: "week")` always began on Monday, while the calendar followed the person's setting (Sunday unless chosen). Two apps could total different weeks.

## Decision
The harness's setting wins. An app may name another day in its JSON: `"weekStart": "Mon"`.

## Why
Two apps doing it differently would confuse the person.

## Alternatives considered
- Monday everywhere (ISO 8601): ignores the setting the calendar already follows.
- Each app chooses: the same week would total differently from app to app.

## Consequences
- With no setting, weeks now begin on Sunday: totals by week change (Food, My Day, Calendar, Day Blocks).
- An app that labels days by position from the week start must name `weekStart`.
- Repeat rules imported from calendars keep their own week start (RFC 5545 `WKST`).
