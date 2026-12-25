// The editor page's wire protocol (ADR 0092), version 1: JSON messages over postMessage between the app (packages/core/richEditor.tsx) and the page (packages/editor/web.tsx). The page is an iframe on web and a WebView on
// iOS and Android; both sides post the same shapes. The app parses the page's messages with `EditorToApp` (contract.ts). Adding a field or message is minor; changing a meaning bumps `V` and both sides refuse other versions.
import type { Block } from "@utopia/blocks/notion";
import type { MenuBlock } from "@utopia/blocks/editor";

export type PageRef = { id: string; title: string };
export const V = 1;
/** App -> page. `hello` (the page has loaded) is answered by `ready`; `init` answers `ready` and carries everything the page needs; `set` replaces the document (another device or the app wrote); `focus` puts the caret at the start or end. */
export type AppToEditor =
  | { v: 1; t: "hello" }
  | { v: 1; t: "init"; blocks: Block[]; editable: boolean; dark: boolean; css: string; pages: PageRef[]; /** What the `/` menu offers besides BlockNote's own. */ more?: MenuBlock[] }
  | { v: 1; t: "set"; blocks: Block[] } | { v: 1; t: "css"; css: string; dark: boolean } | { v: 1; t: "pages"; pages: PageRef[] }
  | { v: 1; t: "editable"; value: boolean } | { v: 1; t: "focus"; at: "start" | "end" };
/** Page -> app: `ready` (the page can take `init`), `change` (the settled document as Notion blocks), `open` (a page mention was tapped), `edge` (the caret left the start or end: a page in chunks moves focus), `height` (the text's height in px),
 * `split` (a database was put in: the whole of the page's blocks with it; the page itself goes on with what stands before it), `undo` (undo was pressed and the page has nothing of its own left to undo), `caret` (whether someone is in the text). */
export type EditorToApp = { v: 1; t: "ready" } | { v: 1; t: "change"; blocks: Block[] } | { v: 1; t: "open"; id: string } | { v: 1; t: "edge"; dir: "prev" | "next" } | { v: 1; t: "height"; px: number } | { v: 1; t: "split"; blocks: Block[] } | { v: 1; t: "undo" } | { v: 1; t: "caret"; on: boolean };
