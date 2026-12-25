# ADR 0092: The Notes editor is BlockNote

- Status: Accepted (owner, 2026-12-18: "go for it blocknote it is"; core entry NOTE2 approved in docs/decisions/core-allow.yaml)
- Date: 2026-12-18

## Context

The owner dislikes the hand-built Notes editor (Tiptap + 10tap-editor + ~200 lines of our own slash menu, drag handle, toggle, callout and selection bar) and wants Notion's feel from a 3rd-party editor. ADR 0073 stays: data is Notion block JSON at the edges, Notes is the Notion app, "Paper" look, never Notion's name, logo or icons.

## Options

1. **BlockNote** (TypeCellOS, MPL-2.0 core, React + Mantine UI): Notion-style blocks, slash menu, side menu with drag handle, formatting toolbar, nested blocks, tables, images, markdown shortcuts and paste, custom blocks and inline content. Built on Tiptap 3 / ProseMirror, which we already ship: `@tiptap/core` resolves to one copy (3.35.2) after removing our direct pins.
2. Plate (Slate, MIT): flexible but a toolkit; the Notion feel is ours to assemble.
3. AFFiNE BlockSuite (MPL-2.0): a whole block-first framework with its own store and canvas; far more than an editor, heavy to embed in a WebView.
4. Whole apps (AFFiNE, AppFlowy, Outline): own data model and shell; cannot sit behind Notion JSON and our sync.

## Decision

BlockNote 0.58.0, pinned exactly: `@blocknote/core`, `@blocknote/react`, `@blocknote/mantine` (all MPL-2.0, checked on the npm registry). **Never add `@blocknote/xl-*`** (GPL-3.0 or commercial). Removed: `@10play/tentap-editor` and our direct `@tiptap/*` dependencies.

- **Where it runs:** the same single inlined page as before (packages/editor, built by scripts/build-editor.mts), an iframe on web and a WebView on iOS and Android. The app (src/renderer/richEditor.tsx) uses `react-native-webview`, which metro maps to the iframe shim on web (src/renderer/webview.web.tsx). Lazy-loaded as before.
- **Wire protocol v1** (packages/editor/protocol.ts, schema in contract.ts): JSON over postMessage. App to page: `hello`, `init`, `set`, `css`, `pages`, `editable`, `focus`. Page to app: `ready`, `change`, `open`, `edge`, `height`, `split`, `undo`. Every message carries `v: 1`; a message with another version is ignored. Adding a field or message is minor; changing a meaning bumps `V`. The page's `change` carries Notion blocks, so Notes' app JSON and the Yjs/TinyBase sync see the same shape as before.
- **Converter** (packages/editor/notionBlocks.ts, `CONVERTER_VERSION` 1): Notion blocks <-> BlockNote blocks, pure data. A block keeps its Notion id as its BlockNote id; the Notion block it came from is remembered, so fields the editor has no slot for (colours, icons, unknown fields) come back untouched. Blocks with no BlockNote block (database, synced block, bookmark, columns, equation, sketch...) travel verbatim in one atom, `opaque`. Mapping: paragraph, heading_1..3 (toggleable too), bulleted, numbered, to_do, toggle, quote, callout (custom block), code, divider, table, image.
- **Styling:** Paper tokens (`--bg --text --raised --accent --pop --font`) sent as CSS in `init` and `css`, mapped onto BlockNote's `--bn-*` variables in packages/editor/page.css. No Notion branding.
- **Bundle:** BlockNote ships 25 UI languages as dynamic chunks (~4 MB); the page is English, so scripts/build-editor.mts stubs every dictionary but `en`.

## Consequences

- Core: src/renderer/richEditor.tsx and lazyEditor.tsx change under the NOTE2 allow entry, net lines <= 0 (richEditor 56 -> 47 lines).
- Page size grows (BlockNote + Mantine + React), see the NOTE2 report for KB before and after. The page loads on first use only.
- Dropped: `[[` page picker (now `@`; back since [ADR 0164](0164-double-brackets-link-a-note-again.md)), the multi-block selection bar (BlockNote selects and drags blocks itself), most `/` items beyond BlockNote's defaults plus Callout and Drawing (Database is back since 2026-12-23: the page hands the blocks over with `split` and the app draws the database between two pages of text; the entries come from `packages/blocks/editor.ts`. Equation and Synced block stay out, because the page can neither draw nor edit them). A sketch can still be drawn and cleared.
- Backward compatibility: stored data is unchanged (Notion block JSON). The old bridge messages (`utopia-open`, `utopia-edge`, `utopia-height`, `utopia-pages`) are gone; the app and page ship together in one bundle.
- Reversal: needs a new record. Licence rule: MPL-2.0 core only; MPL files we modify stay MPL (we modify none).
