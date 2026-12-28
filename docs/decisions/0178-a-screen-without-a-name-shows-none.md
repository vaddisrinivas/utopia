# ADR 0178: a screen that has not named itself yet shows no name

- Status: Accepted by the owner 2026-12-27
- Date: 2026-12-27
- Related: ADR 0059 and ADR 0075 (the frozen core), ADR 0128 (the last change to these options)

## Context
On Android the top bar showed an internal page name such as `app/[id]/index` for about three seconds while Notes loaded. Each screen sets its own title once it is drawn; until then the router shows the route's name.

## Decision
The stack's shared options in `src/app/_layout.tsx` start with an empty title. No line is added.

## Why
Those options are set only there, so nothing outside the core can do it.

## Alternatives considered
1. A title for each route in the layout: more lines, and an app's name isn't known there.
2. "Utopia" as the first title: it would flash and then change on every screen.

## Consequences
- The bar is empty until the screen names itself. A screen that never sets a title shows none.
- No stored or exchanged format changes.
