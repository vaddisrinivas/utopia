# ADR 0112: Replace hand-written modules with libraries already installed

- Status: Accepted
- Accepted by: owner (chat, 2026-12-21: "yeah do it do those replacements we dont want to do all that handwriting")
- Date: 2026-12-21
- Related: ADR 0111, docs/roadmap/reports/REPL1.md

## Context
Some hand-written modules do jobs that a dependency already in package.json (ai, @ai-sdk/*, xstate, rrule, yjs, tinybase, minisearch, date-fns) also does. The owner does not want hand-written code where an installed library fits.

## Decision
Replace a hand-written module only when (a) the library is already installed, (b) the module's tests pass unchanged or are ported without weakening, (c) lines go down, and (d) persisted formats and app JSON behave the same. Otherwise record the reason in docs/roadmap/reports/REPL1.md and leave it. No new dependencies.

## Why
Fewer lines to own, with no new supply-chain surface and no format drift.

## Alternatives considered
- Add new libraries (OpenTelemetry, cron parsers): rejected, new dependencies need their own record.
- Replace everything regardless of tests: rejected, it breaks stored formats and the consent rules.

## Consequences
Each target gets a GO or NO-GO finding with the reason; only GO changes code.
