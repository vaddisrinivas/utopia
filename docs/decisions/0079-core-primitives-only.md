# ADR 0079: The renderer holds primitives only; Notes/Notion and other app features live in JSON

- Status: Accepted (owner, 2026-12-15: "they dont belong there so they must be moved")
- Date: 2026-12-15

## Decision

Core (ADR 0059) is the renderer + hardware bridge. A file belongs in `src/renderer` only if it is a generic primitive any app could use and that JSON cannot express: text input with caret/selection/IME, virtualised list, drag and drop, clipboard, math/rich-text runs drawing, focus (TV), gesture, media, AR/3D views.

Everything app-shaped moves out, in 2.7:
- Notion/Notes: `notionEditor.tsx`, `notion.tsx`, `notePage.tsx`, `notionCells.tsx` → the Notes app's JSON (levels 2–4, ADR 0078) + `packages/blocks` logic, drawn with primitives. What a primitive is missing becomes one small generic primitive (e.g. `BlockEditor` = a list of editable text blocks with keys/selection events; `PropertyRow`; `TableView` with sticky first column), never a Notion-named component.
- Demo player: `demoPlayer.tsx`/`demoTrack.ts` → a system app (JSON overlay) driving existing actions.

## Consequences

- Lane R9 does the extraction (it already owns those files) and the Notes polish in the JSON version.
- Core LOC must go down from 2.7's peak; report before → after. A guard test lists allowed renderer files and fails on Notion/app-named components.

## Also moving in 2.7 (core audit, 2026-12-15)

- R10 (renderer → JSON/primitives): Home's `blockpage.tsx` → Home as a JSON system app on a generic `GridLayout` primitive; `widgetComposer.tsx` → JSON system app; `widget.tsx` + `embedApp.tsx` → one generic `Embed`; `src/app/design.tsx`, `eval.tsx`, `debug.tsx` → JSON system apps (debug builds).
- S2 (shell → packages): Workflows Blockly editor (`src/shell/blocks/*`) → packages/blocks; Notion bridge `sys/notion.ts` logic → packages/blocks; games/discover logic (`sys/discover.ts`, `sys/play.ts`) → packages/blocks; assistant engine `chat.ts` → packages/ai; generated docs `docs/content.gen.ts` → a docs package/asset.
- Kept, with reason: Settings/system handlers in `src/shell/sys/*` (ADR 0076: JSON screens + thin handlers); `commands.ts` (the shared action registry for assistant, Siri, Shortcuts, Spotlight — split per feature only after 2.7 if needed); TimeGrid, Timeline, Board, gridEdit, GameView, scene3dBar, suggest, appKeys, chrome, shellFrames (generic primitives / routing shell).
