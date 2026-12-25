# ADR 0118: An arriving screen always ends visible

- Status: Accepted by the owner 2026-12-22 (07:25, together with ADR 0117). Owner entry in core-allow.yaml pending
- Date: 2026-12-22
- Related: ADR 0059

## Context
On iOS release builds, about one app open in four showed the header over an empty screen (simulator: 13 of 60 opens on 2.8.7, 14 of 60 on 2.8.8). A native view dump of an empty screen showed the app's content in place at full size inside the arriving view (`Arrive`, `packages/core/AppView.tsx`), with that view still at opacity 0: the start of its fade-in. The likely reason, not proven, is that the native driver moves the view without telling React, so a later commit can draw React's older start value.

`packages/core/motion.ts` is a core path (ADR 0059), so the fix needs this record.

## Options
1. Set the end value from JavaScript when the native animation finishes.
2. Run the animation from JavaScript.
3. Never start a replay from 0, which drops the fade.
4. No arrival animation.

Each gave 0 empty screens in 60 opens.

## Decision
Option 1. It is one line and keeps the native driver and the fade.

## Consequences
- No stored format or public API changes.
- Sheets and toasts use the same hook and get the same end value.
- Measured on the simulator only, not on a physical iPhone.
