# ADR 0209: the car lives outside core

- Status: Accepted 2026-12-27
- Date: 2026-12-27
- Related: ADR 0035 (cars), 0036 (thin shell), 0187 (what we stop), 0203 (what needs an installer)

## Context
On 27 December 2026 the owner first asked to remove the car, then kept it: "Keep sms, car, windows", "Just out side core if u can". A change to the car should go out as a signed update and touch nothing the rest of Utopia stands on.

At `c70a482ff` nothing in `packages/core`, `runtime`, `native` or `device` imported the car. In the shell its code was spread over three files: its words and its answer to an ask that needs a yes in `voice.ts`, its capability among the games in `sys/play.ts`, its switch in `sys/modes.ts`.

## Decision
- What only a car needs in the shell is one file, `src/parts/car/index.ts`: the words, the held answer, the capability `car` and the op `modes.cars`. It announces the last two in the registry the shell already has (`provide` and `ops` in `src/shell/capabilities.ts`). `src/shell/sys/registry.ts` loads it with the other system screens. It is not in a list that loads before the renderer: it needs the capability registry, which comes later.
- `src/parts/<name>/` is the folder for such parts. Nothing under `packages/` or `src/app` names one. `test/pkg-graph.test.ts` lists who names the car.
- `packages/native/car.ts` stays where it is. It only reads what the car says of this screen, and the start of the app (`src/app/_layout.tsx`, a core file) puts the driving lock up from it.
- The native code stays in `modules/utopia-voice`.

Names, permissions, services and behaviour are the same as before. No app, no saved data and no sent data changes.

## Why
- The shell's JavaScript goes to phones as a signed update (ADR 0203). JavaScript kept under `modules/` would count as native and need an installer.
- Moving the Kotlin is not a plain move. The bridge's module calls the car (`CarSwitch`, `CarDrive`, `CarMessages`), `Glance.kt` posts the car's messages, and the car's screens call `Glance` and `VoiceBridge`. Two modules would need each other, so one side would need a new interface. On iPhone the car's switch and glance are part of the same Swift module. A native change also needs an installer, and it would take nothing out of core.

## Alternatives considered
1. A building block in `packages/capabilities`: those add components to the app format, and the car adds none.
2. `defineNative`, as for AR and SMS: those are ops an app calls, and no app calls the car.
3. A second native module for the car: see Why.
4. Moving `packages/native/car.ts` too: the start of the app names its path, so a file that forwards would stay and about 32 lines would leave `packages/`. It could only forward to `modules/`, as `packages/native` may not import more of `src`, and there a change needs an installer.

## Consequences
- A new word or answer for cars, or a change to the switch, is a change to one file and needs no installer.
- What stays outside the part and names the car: the device kind `car` in the app format, its start file in `bootstrap/`, one line in the list component (a car shows one line per row), the caller `car` in `packages/device/voice.ts`, and the glance that also feeds the watch.
