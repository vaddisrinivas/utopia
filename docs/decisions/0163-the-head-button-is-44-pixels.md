# ADR 0163: The head bar's main action is as high as a finger needs

- Status: Accepted by the front desk 2026-12-23; core entry by the owner, c8e90c3e4
- Date: 2026-12-23

## Context
The "+ Item" button in the head bar was 36 px high. The crawl counted it in most of its small targets, in 72 folders and more. `hitSlop` does nothing on the web, so the box itself has to be large enough. Only `HeadPrimary` (packages/core/chrome.tsx) draws it; an app or the kit passes a label and an action, no size.

## Decision
Its height and its least width are `theme.minTarget` (44). The bar's own icon buttons already are, so the bar does not grow.

## Alternatives considered
- A smaller pill with a larger invisible box around it: more code in core for the same result.

## Consequences
The pill is 8 px higher. One line of core changes, no net lines.
