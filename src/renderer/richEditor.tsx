// `RichEditor` (ADR 0079, R11): the block editor every document app shares. It is Tiptap in one inlined bundle (packages/editor), driven by 10tap-editor: an iframe on web, a WebView on iOS and Android,
// so it behaves the same everywhere (`/` blocks, markdown shortcuts, nesting, drag, undo, `[[` page links, Indic IME, RTL). The data stays Notion's block JSON: `blocks` binds to the array,
// packages/blocks/tiptapDoc.ts converts to and from the editor's document. `pages` lists {id, title} for `[[` and `@`; `onOpenPage` runs with `id` when a link is tapped; `readOnly` reads only.
import { RichText, TenTapStartKit, useEditorBridge } from "@10play/tentap-editor";
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import { View } from "react-native";
import { isWeb } from "../../packages/device/platform";
import type { Block } from "../../packages/blocks/notion";
import { fromDoc, toDoc, type PM } from "../../packages/blocks/tiptapDoc";
import { appBridge } from "../../packages/editor/bridge";
import type { PageRef } from "../../packages/editor/protocol";
import type { ComponentRenderer } from "./Surface";
import { theme } from "./theme";

const c = theme.paper, EMPTY: Block[] = [];
/** Native loads the page from a string, on first use (the bundle is large); web loads the same page as a same-origin file (public/editor), so the app's CSP holds. */
const WEB = isWeb(), PAGE = { uri: "/editor/index.html" };
const palette = () => `:root{--bg:${c.bg};--text:${c.text};--muted:${c.muted};--border:${c.border};--raised:${c.raised};--accent:${c.accent};--font:${theme.paperFont}}html,body{background:transparent}`; // the page behind it shows through: a note page, or a peek on its panel

/** One editor on `value` (blocks); `onChange` gets the new blocks. `onEdge` hears the caret leave the start or end (a page in chunks moves focus); `focus` is filled with a function that puts the caret at "start" or "end". */
export function BlockEditor({ value: val, onChange, pages, readOnly, onOpen, onEdge, onHeight, focus, label }: { value: Block[]; onChange: (b: Block[]) => void; pages: PageRef[]; readOnly: boolean; onOpen?: (id: string) => void; onEdge?: (dir: "prev" | "next") => void; onHeight?: (px: number) => void; focus?: { current: ((at: "start" | "end") => void) | null }; label?: string }) {
  const mine = useRef(val), seq = useRef(0), [src, setSrc] = useState<string | undefined>(WEB ? "" : undefined);
  const open = useRef(onOpen), edge = useRef(onEdge), tall = useRef(onHeight), change = useRef(onChange);
  useLayoutEffect(() => { open.current = onOpen; edge.current = onEdge; tall.current = onHeight; change.current = onChange; }); // latest callbacks, set after render (not during it)
  // eslint-disable-next-line react-hooks/refs -- these closures read the refs later, from editor events, never during render
  const bridges = useMemo(() => [...TenTapStartKit, appBridge((id) => open.current?.(id), (d) => edge.current?.(d), (h) => tall.current?.(h))], []);
  useEffect(() => { if (!WEB) void import("../../packages/editor/html.gen").then((m) => setSrc(m.editorHtml)); }, []);
  const editor = useEditorBridge({
    bridgeExtensions: bridges, customSource: src || undefined, initialContent: toDoc(val), editable: !readOnly, avoidIosKeyboard: true,
    onChange: () => { // the editor's document becomes blocks, once per settled change
      const n = ++seq.current;
      void editor.getJSON().then((doc) => { const next = fromDoc(doc as PM); if (n === seq.current && JSON.stringify(next) !== JSON.stringify(mine.current)) { mine.current = next; change.current(next); } });
    },
  });
  useEffect(() => { if (val !== mine.current) { const same = JSON.stringify(val) === JSON.stringify(mine.current); mine.current = val; if (!same) editor.setContent(toDoc(val) as never, { emitUpdate: false }); } }, [val]); // eslint-disable-line react-hooks/exhaustive-deps -- another device or the app wrote: the editor shows that
  useEffect(() => void editor.injectCSS(palette(), "utopia-theme"), [c.bg, c.text, c.accent]); // eslint-disable-line react-hooks/exhaustive-deps
  useImperativeHandle(focus, () => (at: "start" | "end") => (editor as unknown as { focus(p: string): void }).focus(at));
  const key = pages.map((p) => `${p.id}${p.title}`).join("|");
  useEffect(() => void (editor as unknown as { setPages(p: PageRef[]): void }).setPages(pages), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return <View aria-label={label} style={{ flex: 1 }}>{src === undefined ? null : <RichText editor={editor} {...(WEB ? { source: PAGE } : {})} />}</View>;
}

export const RichEditor: ComponentRenderer = ({ def, node }) => (
  <View style={[{ flex: 1 }, node.style]} {...node.a11y}>
    <BlockEditor value={(node.resolve(def.blocks) as Block[] | undefined) ?? EMPTY} onChange={(b) => node.write(def.blocks, b)} pages={((node.resolve(def.pages) as { id: string; title?: string }[] | undefined) ?? []).map((p) => ({ id: p.id, title: p.title ?? "" }))} readOnly={def.readOnly !== undefined && node.bool(def.readOnly)}
      label={def.label ? node.string(def.label) : undefined} onOpen={def.onOpenPage ? (id) => node.dispatch(def.onOpenPage, { path: { "@path": "/__page" }, index: 0, id } as never) : undefined} />
  </View>
);
