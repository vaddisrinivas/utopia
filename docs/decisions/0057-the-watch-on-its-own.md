# ADR 0057: The watch is a product: native parts, its own workouts, and a mailbox for when the phone is away

- Status: Accepted (owner: "no compromise", 2026-12-14)
- Date: 2026-12-14

## Context

[ADR 0033](0033-watch-companions.md) made the watch a controller and a glance mirror. That leaves a watch with five components, a timer and a heart-rate readout, which is not what a wrist can do. Apple Watch and Wear OS draw native parts, have a GPS and a heart-rate sensor, a crown or bezel, a workout session, tiles and a Smart Stack, and (LTE models) a network of their own.

## Decision

- **The glance gets what a wrist can use** ([glance.ts](../../packages/device/glance.ts)), built from the app's own rows with no per-app work: `list.keys` (each open item is a check row), `chart` (the first number series), `map` (the first saved place), `stepper` (an action that takes one value whose field holds numbers: Digital Crown or rotary bezel) and `input` (any other one-value action: dictation, Scribble, keyboard). A stepper and an input send their value as the ask's `text`, so the phone's `voice()` path and its consent rules do not change. Cars skip the new kinds.
- **The watch draws these natively** (SwiftUI + Swift Charts + MapKit; Compose for Wear + Canvas). The first-class matrix counts a component as native when the watch's own source draws it.
- **Workouts are the watch's own** (`HKWorkoutSession` + `HKWorkoutRouteBuilder` + Core Location; Health Services `ExerciseClient`): GPS route and heart rate on the wrist, **saved to Health only when the person taps Save**, otherwise discarded. This extends ADR 0033, which kept heart rate unsaved: the live-game sensor session is unchanged.
- **Alarms and timers, the now-playing remote, notifications with actions, the Smart Stack widget (watchOS relevance) and a Wear tile per app** are system surfaces the watch app registers; none sends anything to a server.
- **Standalone mode is a sealed mailbox, not full sync.** A watch with its own network pairs once over the trusted watch link: it makes an x25519 key, the phone answers with a relay room name (derived from a fresh secret only the two know), its own public key and an ask key. The phone then posts each glance sealed to the watch's key into the relay's `/signal` mailbox (the one jobs use, [ADR 0046](0046-portable-jobs.md)); the watch polls it, keeps the newest, and posts its asks sealed to the phone's key with the ask key's MAC. Same seal as the device ring (x25519, HKDF, AES-GCM), so the relay sees sizes and times, never words ([ADR 0020](0020-relay-never-trusted.md)).
  - **Why not a ring member with full sync:** the ring is a CRDT with key epochs and recovery history; the watch would need `devicekeys.ts` and the sync engine ported to Swift and Kotlin (about 1,500 lines twice), a database a wrist cannot hold, and a Nostr or Google transport. What a watch shows is the glance and what it sends is an ask, which the mailbox carries in about 100 lines per side.
  - **Limits, stated:** needs an http relay (not Nostr or Google); the room lives while it is used and at most two hours, so the watch keeps its own unanswered asks and resends them until the phone answers; the phone answers while Utopia runs. Wear OS needs Android 13 (API 33) for X25519 in the platform; older watches stay on the Data Layer link.
  - **A phone that took another's place (2.8.10):** each start the phone says which pairing it holds, in a letter of its own (`{"v":1,"t":"paired","room":"…"}`, an empty room for none). A watch whose pairing names another room opens its built-in copy of an app when that phone can't send newer ones. It keeps the pairing, the apps sent and all data, and goes back to the sent copy when the phone names its room again. Older watches ignore the letter; a watch that never heard one goes by its pairing, as before.
- **The matrix says what a wrist cannot do** (camera, AR, files, printing, serial, large forms, 3D): n/a with a reason each, in `LACKS` and `WATCH_NA` in `scripts/first-class.mts`.

## Why

A watch earns its place by what it does on the wrist (a run, a timer, a tap on an item), not by mirroring the phone. Everything above is a system API on the watch; the data still lives on the phone and the relay is still never trusted.

## Alternatives considered

- The watch in the device ring with full sync: rejected above.
- A `fetch` of the glance from the relay in the clear: breaks ADR 0020.
- Maps with a Google Maps key on Wear: no baked ids; Wear shows distance and bearing and hands the place to the system maps.

## Consequences

`packages/device/watchmail.ts` and `packages/device/watchPost.ts` are the phone's end; `targets/watch` and `plugins/wear` gain the parts above. The watch target adds Maps (MapKit) and Swift Charts to its frameworks; HealthKit gets a write type for workouts and routes.
