# ADR 0033: Watch companions are controllers and heart-rate senders, through the phone

- Status: Accepted (owner)
- Date: 2026-12-12

## Context

[ADR 0032](0032-play-together-live.md) leaves the Apple Watch and Wear OS apps to a follow-up lane and fixes the wire format: a watch is not paired separately, it sends through its phone's channel as a message with `src: "watch"`. A Wear OS app already exists (`plugins/wear`, [Wear Data Layer](../guide/devices.md)) for the glance. The owner wants watches as game controllers and heart-rate senders, with a workout read-back for the fitness app. Heart rate is health data, so the privacy line has to be drawn first.

## Decision

- **Two small watch apps, one job each.** They draw a controller: four buttons, a tap zone, the crown or rotary bezel as an axis, tilt, and a heart-rate readout. They hold no account, no network and no data.
  - **Apple Watch:** a SwiftUI target added at prebuild by `@bacons/apple-targets` (`targets/watch/`). It talks to the iPhone app over WatchConnectivity. Tilt is CoreMotion. Heart rate is an `HKWorkoutSession` with a live builder, which is what keeps the sensor sampling with the wrist down.
  - **Wear OS:** the existing `plugins/wear` module gets a Compose screen. It talks to the phone over the Wearable Data Layer. Tilt is the rotation-vector sensor, rotary is `onRotaryScrollEvent`, heart rate is Health Services `MeasureClient`.
- **The phone has one native module, `modules/utopia-watch`.** It is the phone end of both links: WatchConnectivity on iOS, a `WearableListenerService` on Android. It passes the watch's JSON text to JS as a `message` event and sends JSON text back (`send`). It parses nothing.
- **One adapter in JS.** `packages/device/watch.ts` is the codec: it reads a watch message, checks it against the ADR 0032 shape, clamps numbers and drops anything else. `packages/device/watchLink.ts` is the only file that touches the live link: it takes the module's events through the codec and hands each input to a sink. The live lane sets the sink to the live channel's input; with no live session there is no sink and every message is dropped.
- **Wire format: ADR 0032's, unchanged.** Watch to phone is a message `{ v: 1, t: "in", k, ms, src: "watch", ... }` with `k` one of `btn`, `axis`, `tap`, `tilt`, `hr`. Phone to watch is `{ v: 1, t: "layout", parts }` (which parts to show) and `{ v: 1, t: "session", on, hr }` (a live session started or ended). Under 4 KB, unknown fields and types dropped. Taps and buttons use `sendMessage` only (stale input is worthless, so nothing is queued).
- **Heart rate has two locks.**
  - **The watch measures only while the phone says `session` with `hr: true`.** The phone says so only while the person is in a live session whose layout asks for heart rate, and says `on: false` when it ends. The watch stops on its own when the phone has been unreachable for 15 seconds.
  - **The phone forwards a reading only into a live session the person joined.** The adapter has no sink outside one, so a reading is dropped. Nothing is stored, logged, synced or sent anywhere else. The Apple Watch workout session is discarded, not saved to Health.
- **Workouts for the fitness app use what is already there.** The `health` native op reads finished workouts from HealthKit and Health Connect, read-only, behind the app's own permission and the system prompt ([ADR 0021](0021-apps-stay-data-only.md)). The watch apps add nothing to it and write nothing to Health.
- **No baked ids or keys.** The watch app's bundle id and the Wear OS application id derive from the phone app's, as the existing Wear module does. Both are signed by whoever builds.
- **Each says what it can't do.** The Apple Watch app needs watchOS 10 and an iPhone; the Wear OS app needs Wear OS 3 (API 30) and Google Play services on the phone. A phone with no watch sees nothing change.

## Why

- **Through the phone** means the watch needs no network, no pairing screen and no second room: ADR 0032 already says so.
- **A target library** (`@bacons/apple-targets`) saves writing Xcode project edits by hand, which is the part that breaks on every Expo update.
- **Extending the Wear module** keeps one Wear OS app, with one signing identity, one install and one Data Layer service.
- **Two locks on heart rate** make it impossible for a sensor to run, or a reading to travel, without a session the person chose.
- **Text across the native boundary** keeps the codec in one TypeScript file with unit tests; Swift and Kotlin only carry bytes.

## Alternatives considered

- **A native Swift watch app written into the Xcode project by hand** (as `plugins/voice.js` does for the app): the watch target needs a product, an embed phase and its own build settings; a library does it better.
- **A separate Wear OS app:** two installs and two signing keys for the same watch.
- **Heart rate always on, filtered on the phone:** the sensor would run, and the reading would leave the watch, with no session.
- **Saving the watch workout to Health:** useful, but it writes health data a game session did not ask for.
- **Watch-to-relay input:** the relay would see input, which ADR 0032 rules out.

## Consequences

- A new module, a watch target, a Compose screen in the Wear module, a codec, an adapter and their tests. No change to the live lane's files except setting the adapter's sink.
- A watchOS build needs Xcode's watch simulator runtime; a Wear OS build needs the Compose compiler plugin in the wear module.
- Two emulators cannot be paired without Google Play, so the phone-side Data Layer path is checked on real hardware at the release gate ([ADR 0015](0015-one-release-after-device-checks.md)); the codec, the adapter and each watch UI are tested without a phone.

## Update 2026-12-14: the watch is a first-class surface, not only a controller

- **One small spec subset, the glance** (UTOPIA.md Phase 4): five node kinds, `text`, `stat`, `ring`, `list` and `button`, each an A2UI component. `packages/device/glance.ts` builds a `view` of them for every app from its own data (its name, a ring for its first number with a progress, its numbers, what is open, its action buttons) and one `stat` for the tile and complication. A button is a `run` ask for that app's action.
- **Carried the same way.** Wear OS keeps the Data Layer item and `/utopia/ask` of the glance lane (`modules/utopia-voice`). The Apple Watch gets `{ v: 1, t: "glance" }` and `{ v: 1, t: "done" }` as application context through `modules/utopia-watch`, and asks as `{ v: 1, t: "ask" }` (`run`, `check`, `say`, bounded by `decodeAsk`). Both reach `voice()` with `via: "watch"`, so a watch is its own caller for consent: it runs like Siri, and an action that takes something away asks on the phone.
- **Libraries.** SwiftUI and WidgetKit through `@bacons/apple-targets` (`targets/watch`, and `targets/watch-widget` for the complication, sharing the glance in the App Group `group.<app id>`); Compose for Wear, Tiles, Complications and Health Services on Wear OS. No new JS dependency.
- **Watch-native ops.** Haptics for every answer, dictation (TextFieldLink; RecognizerIntent), timers with notification actions, and heart rate (HKWorkoutSession; MeasureClient) behind its permission. Each runs on the watch; none sends anything to the phone outside a live session.
- **Standalone.** The watch keeps the last glance. Asks made with the phone away are queued (`transferUserInfo` on Apple Watch, a file flushed when the glance next arrives on Wear OS) and run later.

## Update 2026-12-27

The phone side of live input (`watchTo`, `decodeWatch`, `watchLayout`, `watchSession`) is removed: live play never called it, so no session was ever announced and no reading was ever forwarded. The glance and the asks are unchanged. The watch apps still understand `session` and `layout`.
