# ADR 0142: an app covered as it opens knows it is covered

- Status: Accepted by the front desk 2026-12-22, core access by the owner (entry ANDLOOP, 9d7ff20bc)
- Date: 2026-12-22
- Related: ADR 0128 (links to open screens on Android), ADR 0053 (app chrome), ADR 0090 (core entries)

## Context
Now and then, opening apps by link ended in React's "Maximum update depth exceeded" and the error screen. Only the app on top may hand up its sections and header actions. The app screen assumed it was on top and learned otherwise from a blur event. When two links wait together (the phone is busy), the router opens both apps in one step: the first is covered before it was ever on top, and gets no blur event. Both apps then published to one store on every render, each redrawing the other without end.

The cause is proven in the browser. On Android it is not proven yet: the error and the end screen are the same, and the check on an emulator is still to be done.

## Decision
The app screen (`src/app/app/[id]/index.tsx`) asks the router with `useIsFocused()`, which is right from the first render. The state and the two event listeners go.

## Why
Only this screen decides whether its app may publish. The change is one line less, and it removes the wrong starting value instead of catching the loop later.

## Alternatives considered
- Publish only when an app's own sections change: stops the loop, but a covered app could still replace the sections of the open one.
- Space links out in time: depends on how busy the device is.

## Consequences
- Two links at once in the browser: the error in 6 of 6 tries before (Chromium and WebKit), 0 of 8 after. `test/coveredApp.test.tsx` replays it.
- A test that mounts the app screen with a mocked router must give it `useIsFocused`.
- No stored or exchanged format changes.
