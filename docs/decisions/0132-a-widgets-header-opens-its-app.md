# ADR 0132: a widget's icon and title open its app

- Status: Accepted by the front desk 2026-12-22, core access by the owner (entry COREFIX, 67949e189)
- Date: 2026-12-22

## Context
Only an unmarked corner of a widget opened the app.

## Decision
The header row (icon and title) is one button named "Open <app>", and replaces the corner. A widget marked `inert`, or one with no app, has no button. Buttons inside the widget keep their own tap.

## Consequences
The top right corner below the header no longer opens the app. No stored or exchanged format changes.
