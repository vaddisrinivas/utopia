# ADR 0121: A2UI numbers written with thousands separators

- Status: Accepted by the owner 2026-12-22 (10:11). Owner entry in core-allow.yaml pending
- Date: 2026-12-22

## Context
a2ui `num` read "1,200" as NaN, so `numeric` checks and number formatting failed on text the rest of the app reads as 1200. `packages/a2ui` is frozen.

## Decision
One line, `num` in `packages/a2ui/functions.ts`: text in groups of two or three digits ending in a group of three ("1,234,567", "1,00,000") is read without its commas. Comma decimals ("12,50") stay NaN. Values of type number are unchanged.

## Why
It matches `amountText` (`packages/util/decimal.ts`) for grouped numbers, including Indian grouping.

## Alternatives considered
Leave it; strict western grouping only (misses Indian grouping); use `@utopia/util/decimal` (a2ui must not import other packages).

## Consequences
No stored or exchanged format change.
