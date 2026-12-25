# ADR 0154: Device features loaded when an app uses one

- Status: Accepted by the front desk 2026-12-23
- Condition: the iPhone half counts as not done until it has run on a simulator or a phone
- Date: 2026-12-22
- Related: [ADR 0099](0099-device-features-port.md)

## Context
ADR 0099 (accepted 2026-12-22) brings in twelve device features built on a branch from before the packages moved. Read against today's code, that branch let one app read another's route, posted notifications without asking, kept a recording's raw sound in the cache, and added Google ML Kit and MapLibre. Start-up code has 2 KB left.

## Decision
1. The features are written again on today's packages, not merged. `packages/native/deviceOps.ts` holds each op's permission and is all that loads at start. `deviceRun.ts` loads a feature's file the first time an app uses it.
2. Everything a feature keeps (route, live status, map part, data pack, alarm) belongs to one app, stays on the device, and goes when the app is removed.
3. No Google ML Kit of our own: its licence isn't an open one. Text and codes come from the readers already in the app. Android has no picture labels, and the answer's `missing` says so.
4. No MapLibre. A saved map part is picture tiles from a server the app names, drawn by the Map component (`region`). openstreetmap.org's tiles are refused because its policy forbids saving them. `mapStyle`, which nothing drew, is left out.
5. Android's address book is read only: the build blocks the permission to change it. An import gives the file to open in Contacts.
6. An alarm's sound belongs to its notification, so it rings on if Android ends Utopia.
7. `@dagrejs/dagre` 3.1.5 (MIT), already in the lockfile for the tools, places a diagram's boxes.
8. Wallet passes stay missing: they need the owner's Apple certificate.

## Why
An app that never records a route pays nothing for it, and a merge would have brought in the old branch's faults.

## Alternatives considered
- Merging the branch: 69 conflicts, and the faults above.
- MapLibre: a large library for a map the Map component already draws. It stays the choice if maps need lines, areas and vector styles (gap `map-layers`).
- Whisper for transcription: a model to download. The phone's own recogniser works on the device.

## Consequences
- app.file 2.17.0: Accepted by the front desk 2026-12-23, owner informed. It adds 24 action names to 2.16.0 and, with [ADR 0155](0155-an-apps-own-page-colours.md), the field `look`; nothing else changes (`test/contract-app-2-17.test.ts`). An app that uses none of them stays as it was.
- An older Utopia refuses an app that uses them and installs nothing. 2.8.7 says "This app needs a newer Utopia: it uses native:alarmSet" only when the app lists the action in `utopia.needs`. Without that it says "unknown native alarmSet; use share, haptic, …" and lists every action it knows. So an app that uses one of the 24 names it in `utopia.needs` (or in `utopia.wants`, when it is of use without it). `utopia-check` and the catalog build refuse it otherwise; the app maker and the family generator write the entry (`packages/spec/src/needs.ts`).
- The app asks for more in its manifests: writing eight kinds of health data, and AlarmKit's text. Google Play asks for a declaration for the health ones.
- The iOS half is type-checked where it doesn't need Expo's own module; it has not been run.
