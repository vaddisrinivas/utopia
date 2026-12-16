# ADR 0070: Renderer queue: the only core changes in 2.7 (R1 to R4)

- Status: Accepted (owner, 2026-12-15: approved the 2.7 plan, "go alllanes")
- Date: 2026-12-15

## Context

[ADR 0059](0059-core-freeze.md) freezes `src/renderer/`, `src/a2ui/` and `packages/native/registry.ts`; a core change needs an Accepted ADR. Four 2.7 items cannot be apps or packages because they change what a component does or how it draws: a press lost inside a clamped Text, device code inside presenters, the demo player, million-row lists, and window, drag and clipboard behaviour. One ADR names them all, with exact files, so lanes R1 to R4 are reviewed once and can run two at a time.

## Decision

Lanes R1 to R4 (and only they) may change core in 2.7. Every commit cites "ADR 0070". Each lane edits only its own list; a file in two lists is a conflict, so those lanes run one after the other. "new" = file created by the lane.

| Lane | Change | Files (src/renderer unless noted) |
| --- | --- | --- |
| R1 | Fix: a Text with `maxLines` inside a Button expands on tap and swallows the press (the Text must not take the responder). Renderer decoupled from device code: presenters reach hardware only through `packages/native/registry.ts` ops, never `expo-*` / `react-native-*` device imports. | `basicCatalog.tsx`, `kit.tsx`, `ui.tsx`, `theme.ts`, `panel.tsx`, `widget.tsx`, `thumb3d.tsx`, `arNative.tsx`, `ar.tsx`, `GameView.tsx`, `SkiaDraw.tsx`, `Tilt.tsx`, `packages/native/registry.ts` |
| R2 | Demo player: plays an app's demo track (`spec/v3/demo.schema.json`) over the real components: steps move a ghost pointer, type, tap, wait, caption. Reduced motion: static steps with captions, no movement. | `demoPlayer.tsx` (new), `demoTrack.ts` (new), `AppView.tsx`, `MotionBox.tsx`, `motion.ts`, `utopiaCatalog.tsx`, `src/a2ui/types.ts` |
| R3 | Virtualized lists with `@shopify/flash-list` 2.x (new architecture, JS only); worker-backed data hooks (query, sort, filter off the UI thread) for 1M rows. Web checked in the R3 spike; fallback `@legendapp/list`. | `Collection.tsx`, `gridEdit.tsx`, `Timeline.tsx`, `TimeGrid.tsx`, `virtualList.tsx` (new), `dataHooks.ts` (new), `dataWorker.ts` (new) |
| R4 | Multi-window; drag and drop between apps; rich clipboard (text, HTML, image, file, app-typed item); app-declared shortcuts and menus. | `appKeys.tsx`, `paste.ts`, `reorder.tsx`, `chrome.tsx`, `dnd.tsx` (new), `clipboard.ts` (new), `windows.ts` (new), `menus.ts` (new), `embedApp.tsx` (new, ADR 0073 `Embed` with `app`), `AppView.tsx` (one line: register it; amended, R2 merged), `src/a2ui/actions.ts`, `desktop/` |

Disjoint pairs, safe at once: R1 with R3, R1 with R4, R2 with R3, R2 with R4, R3 with R4. R1 with R2 are disjoint too, except a lane that needs `basicCatalog.tsx` registers through R1's export after R1 merges. If a lane finds it needs a file outside its list, it stops and amends this ADR first.

Rules for all four:
- Presenters stay pure: props and scope in, elements out. New device access goes through a registry op.
- No new component name or message type without the spec 3 contract (ADR 0067).
- Each lane ships a focused test and, for R1, a browser check that taps a clamped Text inside a Button.
- Size budget in `scripts/size-budget.json` still applies; no growth beyond the lane's reason line.

## Why

One reviewed list is cheaper than four ADRs and makes parallel work safe by file, not by hope. The demo player, lists and windows need to sit in the renderer because they decide what every app draws on every device; the press fix is a bug in a presenter. Libraries (flash-list) replace hand-written list code ([ADR 0009](0009-libraries-over-handwritten-code.md)).

## Alternatives considered

- One ADR per lane: four reviews for one idea, and no view of overlaps.
- Demo player as a package: it must wrap real rendered components and hook the Surface; a package cannot without core hooks.
- Hand-rolled virtualization: more lines, worse recycling than flash-list.
- Leave the Text fix to the app JSON (drop `maxLines` in Buttons): hides a renderer bug in every app.

## Consequences

- The core guard accepts commits that cite "ADR 0070" and touch only the lane's files; other core edits still fail.
- After R4, desktop windows and drag-drop are renderer features, so apps declare them in JSON and the contracts gain their fields.
- When R1 to R4 merge, ADR 0059's freeze applies again; this ADR is spent.
- Governs lanes: R1, R2, R3, R4. Related: L37, L38 (demo content), L33 (large data fixtures).
