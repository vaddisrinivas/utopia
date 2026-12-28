# ADR 0208: optional parts live outside the core

- Status: Accepted (the owner on 27 December 2026: "Keep sms, car, windows", "AR as well", "Just out side core if u can")
- Date: 2026-12-27
- Related: ADR 0025 (building blocks), ADR 0059 (the frozen core), ADR 0097 (the load port), ADR 0203 (what needs an installer)

## Context

Few apps use augmented reality or the code from a text, but their code was loaded with everything else. The AR view was looked up while the buttons under every 3D scene loaded, and the code from a text was written inside `packages/native/device.ts`. A fault there could stop more than its own part.

## Decision

- An optional part keeps its JavaScript in `src/parts/<name>/`: `ar` and `sms` today.
- `src/parts/index.ts` is the one list of them. The shell loads it at start (`src/shell/host.ts`), and so do the runner and the MCP server.
- The list fills registries that were already there: `defineNative` for an op, and the load port (`packages/util/loadPort.ts`) for the AR view and its screen. `packages/` knows those registries and never a part.
- A part loads the first time it is used; at start none of its code runs, so a fault in it can't stop the start. The AR view loads only for a scene that asks for "View in your room".
- When a part fails, "This part couldn't open. The rest still works" stands in its place. If the AR view fails, a 3D scene offers the phone's own viewer, as on a phone without AR. If only the AR screen fails, the sentence stays under the scene until the scene opens again. If the check of an `ARScene` fails, the scene isn't shown: it is the check that refuses files that are too big.
- `test/boundaries.test.ts` refuses an import of a part from anywhere else, and one that would load at start.

The names in the app file, the permissions and the apps don't change.

## Why

A fault stays with those who use the part, and all of it is JavaScript that a signed update can replace.

## Alternatives considered

- **The JavaScript beside the native code in `modules/`:** `scripts/release.sh` counts every change there as native and asks for a new installer. An update could then not cure a fault.
- **A folder inside `packages/`:** it isn't outside the core.
- **Taking the parts out:** the owner wants them to stay.

## Consequences

Some of it stays in `packages/`:

- The permission of each op, because the checks of an app file read it without the shell.
- `ARScene` in `packages/kit/capabilities/ar`: it is the published component, and the generated list of components may not import the shell.
- `packages/scene/native.ts` and `arSounds` in `packages/native/sceneExport.ts`: they turn the published scene format into data and load nothing of AR.
- "Room maps" in `packages/native/erase.ts`: erasing the device must work when the AR part doesn't.
- `codeIn` in `packages/util/text.ts`: it finds a code in a text and is tested through the device package.

One limit: on a phone, an error thrown while a part's file loads may be reported as fatal and close the app, although only when the part is used. So a part looks up its native half inside a function, never as its file loads. This is from reading Metro's loader, not tried on a phone.

The native code in `modules/utopia-ar` and `modules/utopia-sms` still needs an installer when it changes.
