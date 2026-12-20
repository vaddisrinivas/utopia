// The Notes editor page (ADR 0092): BlockNote (Tiptap/ProseMirror) built once into an inlined HTML page (scripts/build-editor.mts), loaded as an iframe on web and a WebView on iOS and Android.
// BlockNote supplies caret, selection, IME, RTL, undo, markdown shortcuts, slash menu, side menu with drag handle, formatting toolbar, nesting, tables and images. This file adds callout, page mentions (`@`) and `opaque`,
// the one atom for every Notion block the editor has no block for (kept verbatim, ADR 0073), and speaks packages/editor/protocol.ts with the app. Notion blocks <-> BlockNote blocks: notionBlocks.ts.
import { BlockNoteSchema, defaultBlockSpecs, defaultInlineContentSpecs, filterSuggestionItems, insertOrUpdateBlockForSlashMenu } from "@blocknote/core";
import { BlockNoteView } from "@blocknote/mantine";
import { SuggestionMenuController, createReactBlockSpec, createReactInlineContentSpec, getDefaultReactSlashMenuItems, useCreateBlockNote } from "@blocknote/react";
import "@blocknote/mantine/style.css"; // bundled by scripts/build-editor.mts
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Block } from "../blocks/notion";
import { parseSketch, sketchText, strokePath, SKETCH_H, SKETCH_W } from "../blocks/richtext";
import { newId } from "../runtime/id";
import { fromBN, toBN, type BN, type Origin } from "./notionBlocks";
import { V, type AppToEditor, type EditorToApp, type PageRef } from "./protocol";

/** The WebView (native, or the iframe shim on web: src/renderer/webview.web.tsx) puts `ReactNativeWebView` on the page when it loads. */
const send = (m: { t: EditorToApp["t"]; [k: string]: unknown }) => (window as unknown as { ReactNativeWebView?: { postMessage(s: string): void } }).ReactNativeWebView?.postMessage(JSON.stringify({ ...m, v: V }));
const rt = (s: string) => ({ type: "text", text: { content: s, link: null }, plain_text: s, annotations: { bold: false, italic: false, strikethrough: false, underline: false, code: false, color: "default" }, href: null });
const fresh = (type: string, payload: object): Block => ({ object: "block", id: newId(), type, [type]: payload, has_children: false, archived: false }) as unknown as Block;

const Callout = createReactBlockSpec({ type: "callout", propSchema: { icon: { default: "💡" } }, content: "inline" } as const, {
  render: ({ block, contentRef }) => <div className="callout"><span contentEditable={false} className="ic">{block.props.icon || "💡"}</span><div ref={contentRef} className="kids" /></div>,
});
const Mention = createReactInlineContentSpec({ type: "mention", propSchema: { id: { default: "" }, title: { default: "" } }, content: "none" } as const, {
  render: ({ inlineContent: c }) => <a role="link" className="mention" onClick={(e) => { e.preventDefault(); send({ t: "open", id: c.props.id }); }}>{c.props.title || "Untitled"}</a>,
});
/** An inline Notion rich_text item the editor does not edit (equation, user/date mention): its JSON, shown as its text. */
const Rt = createReactInlineContentSpec({ type: "rt", propSchema: { item: { default: "{}" } }, content: "none" } as const, { render: ({ inlineContent: c }) => <span className="rt">{String(JSON.parse(c.props.item).plain_text ?? "")}</span> });
/** A sketch is a canvas, a database or page a card, an equation its source; the rest says what it is. Drawing writes the strokes back into the block. */
const Opaque = createReactBlockSpec({ type: "opaque", propSchema: { block: { default: "{}" } }, content: "none" } as const, {
  render: ({ block, editor }) => {
    const b = JSON.parse(block.props.block) as { type: string; [k: string]: any }, p = b[b.type] ?? {}, words = (r: any[] = []) => r.map((x) => x.plain_text ?? "").join("");
    const [live, setLive] = useState<ReturnType<typeof parseSketch>[number] | null>(null);
    const save = (next: unknown) => editor.updateBlock(block, { props: { block: JSON.stringify(next) } } as never);
    if (b.type === "code" && p.language === "sketch") {
      const strokes = parseSketch(words(p.rich_text)), all = live ? [...strokes, live] : strokes;
      const at = (e: React.PointerEvent<SVGSVGElement>): [number, number] => { const r = e.currentTarget.getBoundingClientRect(); return [Math.round(((e.clientX - r.left) / r.width) * SKETCH_W), Math.round(((e.clientY - r.top) / r.height) * SKETCH_H)]; };
      const write = (list: typeof strokes) => save({ ...b, [b.type]: { ...p, rich_text: list.length ? [rt(sketchText(list))] : [] } });
      return <div className="opaque" data-opaque="sketch" contentEditable={false}>
        <svg viewBox={`0 0 ${SKETCH_W} ${SKETCH_H}`} role="img" aria-label={`Drawing, ${strokes.length} ${strokes.length === 1 ? "stroke" : "strokes"}`} onMouseDown={(e) => e.preventDefault()}
          onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); setLive({ color: "ink", points: [at(e)] }); }} onPointerMove={(e) => live && setLive({ ...live, points: [...live.points, at(e)] })}
          onPointerUp={() => { if (live) { write([...strokes, live]); setLive(null); } }}>{all.map((s, i) => <path key={i} d={strokePath(s)} className="stroke" />)}</svg>
        <button type="button" aria-label="Clear the drawing" onClick={() => write([])}>Clear</button></div>;
    }
    return <div className="opaque" data-opaque={b.type} contentEditable={false}>{b.type === "equation" ? <code>{p.expression ?? ""}</code> : <span className="card">{`${p.title ?? b.type.replace(/_/g, " ")} (${b.type.replace(/_/g, " ")})`}</span>}</div>;
  },
});
const schema = BlockNoteSchema.create({ blockSpecs: { ...defaultBlockSpecs, callout: Callout(), opaque: Opaque() }, inlineContentSpecs: { ...defaultInlineContentSpecs, mention: Mention, rt: Rt } });
type Ed = typeof schema.BlockNoteEditor;

/** Messages can arrive before React has mounted the editor (the app answers the page's load at once): they wait here. */
let handle: ((m: AppToEditor) => void) | null = null;
const early: AppToEditor[] = [];
const hear = (e: MessageEvent) => { const m = (typeof e.data === "string" ? JSON.parse(e.data) : e.data) as AppToEditor | undefined; if (m && m.v === V) (handle ? handle(m) : early.push(m)); };
window.addEventListener("message", hear); document.addEventListener("message", hear as never);

const App = () => {
  const editor = useCreateBlockNote({ schema, uploadFile: (f: File) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(r.error); r.readAsDataURL(f); }) });
  const [state, set] = useState({ editable: true, dark: false }), pages = useRef<PageRef[]>([]), origin = useRef<Origin>(new Map()), quiet = useRef(false), root = useRef<HTMLDivElement>(null);
  const show = (blocks: Block[]) => { quiet.current = true; origin.current = new Map(); editor.replaceBlocks(editor.document, (blocks.length ? toBN(blocks, origin.current) : [{ type: "paragraph" }]) as never); setTimeout(() => { quiet.current = false; }); };
  const theme = (css: string) => { let s = document.getElementById("utopia-theme"); if (!s) { s = document.createElement("style"); s.id = "utopia-theme"; document.head.append(s); } s.textContent = css; };
  useEffect(() => {
    const on = (m: AppToEditor) => {
      if (m.t === "hello") send({ t: "ready" });
      else if (m.t === "init") { pages.current = m.pages; theme(m.css); set({ editable: m.editable, dark: m.dark }); show(m.blocks); }
      else if (m.t === "set") show(m.blocks); else if (m.t === "css") { theme(m.css); set((s) => ({ ...s, dark: m.dark })); } else if (m.t === "pages") pages.current = m.pages;
      else if (m.t === "editable") set((s) => ({ ...s, editable: m.value }));
      else if (m.t === "focus") { const d = editor.document; editor.setTextCursorPosition(m.at === "start" ? d[0] : d[d.length - 1], m.at); editor.focus(); }
    };
    handle = on; early.splice(0).forEach(on);
    return () => { handle = null; };
  }, [editor]);
  useEffect(() => { // the page may be split in chunks: each tells the app how tall its text is
    const el = root.current!; let last = 0;
    const ro = new ResizeObserver(() => { const px = Math.ceil(el.getBoundingClientRect().height); if (px !== last) { last = px; send({ t: "height", px }); } });
    ro.observe(el); return () => ro.disconnect();
  }, []);
  /** The caret at the document's start or end hands focus to the neighbouring chunk of the page (the app decides whether there is one). */
  const keys = (e: React.KeyboardEvent) => {
    const sel = editor.prosemirrorState.selection, d = editor.document, cur = editor.getTextCursorPosition().block, dir = ["ArrowUp", "ArrowLeft", "Backspace"].includes(e.key) ? "prev" : ["ArrowDown", "ArrowRight"].includes(e.key) ? "next" : null;
    if (!dir || !sel.empty || cur.children.length) return;
    const first = cur.id === d[0].id, last = cur.id === d[d.length - 1].id, off = sel.$from.parentOffset, size = sel.$from.parent.content.size;
    if ((dir === "prev" && first && off === 0 && (e.key !== "Backspace" || d.length === 1)) || (dir === "next" && last && off === size)) { e.preventDefault(); send({ t: "edge", dir }); }
  };
  const slash = async (q: string) => filterSuggestionItems([...getDefaultReactSlashMenuItems(editor), { title: "Callout", subtext: "A highlighted note", aliases: ["callout", "note", "info"], group: "Basic blocks", onItemClick: () => insertOrUpdateBlockForSlashMenu(editor, { type: "callout" } as never) },
    { title: "Drawing", subtext: "Sketch with your finger or pen", aliases: ["sketch", "draw", "drawing"], group: "Media", onItemClick: () => insertOrUpdateBlockForSlashMenu(editor, { type: "opaque", props: { block: JSON.stringify(fresh("code", { rich_text: [], language: "sketch", caption: [] })) } } as never) }], q);
  const at = async (q: string) => pages.current.filter((p) => p.title.toLowerCase().includes(q.toLowerCase())).slice(0, 8).map((p) => ({ title: p.title || "Untitled", onItemClick: () => editor.insertInlineContent([{ type: "mention", props: { id: p.id, title: p.title || "Untitled" } }, " "] as never) }));
  return <div ref={root} onKeyDownCapture={keys}><BlockNoteView editor={editor} theme={state.dark ? "dark" : "light"} editable={state.editable} slashMenu={false}
    onChange={(ed: Ed) => { if (quiet.current) return; const doc = ed.document as unknown as BN[], blocks = fromBN(doc, origin.current), one = doc.length === 1 && doc[0].type === "paragraph" && !(doc[0].content as unknown[])?.length && !origin.current.has(doc[0].id); send({ t: "change", blocks: one ? [] : blocks }); }}>
    <SuggestionMenuController triggerCharacter="/" getItems={slash} /><SuggestionMenuController triggerCharacter="@" getItems={at} /></BlockNoteView></div>;
};
createRoot(document.getElementById("root")!).render(<App />);
