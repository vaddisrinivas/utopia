# Notes page editor (DocPage + packages/editor)

- The page is one scroll: cover, icon, title, properties and the editor all scroll together. The editor iframe is exactly as tall as its text (`HEIGHT` message, `tell()` in `packages/editor/web.tsx`); it has no scrollbar of its own. An open `/` or `[[` menu makes it taller instead of being clipped, then scrolls the page to the menu.
- Arrow keys are ProseMirror's. `Utopia` shortcuts only hand the caret to a neighbouring chunk at the start or end of a chunk, and not while a menu is open (the menu owns Up/Down/Enter/Esc).
- Cover: one CSS string in the row's `color`: a plain colour (older notes), a gradient from `packages/blocks/covers.json` (add a cover by adding an entry), or `url(data:image/jpeg…)` from "Upload" (web, scaled to 1400px). Full content width, 200px tall (120px under 600px wide). One "Edit cover" button opens a panel under it (full width on phones; outside click, Esc and Done close it) with the built-ins, palette colours, Upload and Remove cover.
- Icon, title, properties and body share one left edge (`EDGE` in docPage.tsx).
- The `/` menu flips above the caret when the app page has less room below than the menu (web, via the parent frame); it is capped at 260px with its own scroll and keeps the selected row in view. The iframe is forced to `padding-bottom:120px` on web: the scroll-anchoring library otherwise pads a scrolled iframe and its height creeps up.
- Icon: 64px emoji above the title, overlapping the cover's bottom edge; click to change.
- The Notes app has no back arrow of its own: the shell header has it.
- Test: `E2E_URL=… npx playwright test --project=notes -g "grows with its text"` (`R94_SHOTS=<dir>` also saves 390/844/1440 shots).
