# ADR 0204: what every counting app repeats is in the format once

- Status: Accepted 2026-12-27
- Date: 2026-12-27
- Related: ADR 0089 (specs), docs/design/component-packs.md

## Context
A +1 tapped on two devices counts twice only when each tap is an entry of its own (`counted`, `recount`). Sixty apps of the catalog do so, and each carried the same steps: about 700 bytes to work out a time later than any entry seen, and about 1,200 bytes for the question asked when two devices had different numbers. The catalog went over its 26.6 MB.

## Decision
Two additions to the format, for any app that counts:
- A function `nextAt(lists)`: now, or one thousandth of a second after the newest `at` in those lists.
- A built-in pack `counting` with one block, `CountQuestion(rows, title, count, run)`. It is a template of built-in components, like the packs before it.

And one gap closed in packs: `visible` on a block now hides it. It was dropped before. When the block's own top component has a `visible` too, both must hold.

The entry itself, the actions and the list stay in the app.

## Why
Functions and packs are the two ways the format already shares things. Both are pure: they read what the app hands them, and store and permit nothing.

## Alternatives considered
1. Shorter JSON only: about 30 KB of the 77 KB needed.
2. An app's own function (`utopia.functions`) for the time: still one copy in each app.
3. A new action that writes the entry: shorter still, but a new action has to be known to every place that checks, explains and runs actions, and it would fix the names of an app's lists.
4. A higher limit: refused by the owner.

## Consequences
- An app file from before keeps working: `counted`, `recount` and the long form are unchanged. No saved or synced data changes, so the new version of an app opens the data of the old one as it is.
- An app that uses either lists `function:nextAt` in `utopia.needs`; the build adds it. Utopia 2.8.9 then answers "This app needs a newer Utopia: it uses function:nextAt" and an installed copy stays as it was.
- `nextAt` and `CountQuestion` can't change their meaning later, only gain optional arguments.
