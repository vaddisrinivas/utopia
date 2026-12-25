// The Notes editor page (ADR 0092): BlockNote (Tiptap/ProseMirror) built once into an inlined HTML page (scripts/build-editor.mts), loaded as an iframe on web and a WebView on iOS and Android.
// BlockNote supplies caret, selection, IME, RTL, undo, markdown shortcuts, slash menu, side menu with drag handle, formatting toolbar, nesting, tables and images. This file adds callout, page mentions (`@` or `[[`) and `opaque`,
// the one atom for every Notion block the editor has no block for (kept verbatim, ADR 0073), and speaks packages/editor/protocol.ts with the app. Notion blocks <-> BlockNote blocks: notionBlocks.ts.
import { BlockNoteSchema, defaultBlockSpecs, defaultInlineContentSpecs, filterSuggestionItems, insertOrUpdateBlockForSlashMenu } from "@blocknote/core";
import { BlockNoteView } from "@blocknote/mantine";
import { SuggestionMenuController, createReactBlockSpec, createReactInlineContentSpec, getDefaultReactSlashMenuItems, useCreateBlockNote } from "@blocknote/react";
import "@blocknote/mantine/style.css"; // bundled by scripts/build-editor.mts
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Block } from "@utopia/blocks/notion";
import type { MenuBlock } from "@utopia/blocks/editor";
import { isDb, walk } from "@utopia/blocks/notionTree";
import { parseSketch, sketchText, strokePath, SKETCH_H, SKETCH_W } from "@utopia/blocks/richtext";
import { newId } from "@utopia/util/id";
import { linkWords, fromBN, toBN, type BN, type Origin } from "./notionBlocks";
import { make } from "@utopia/blocks/editor";
import { begin } from "./begin";
import { V, type AppToEditor, type EditorToApp, type PageRef } from "./protocol";

/** The WebView (native, or the iframe shim on web: packages/core/webview.web.tsx) puts `ReactNativeWebView` on the page when it loads. */
const send = (m: { t: EditorToApp["t"]; [k: string]: unknown }) => (window as unknown as { ReactNativeWebView?: { postMessage(s: string): void } }).ReactNativeWebView?.postMessage(JSON.stringify({ ...m, v: V }));
const rt = (s: string) => ({ type: "text", text: { content: s, link: null }, plain_text: s, annotations: { bold: false, italic: false, strikethrough: false, underline: false, code: false, color: "default" }, href: null });

const Callout = createReactBlockSpec({ type: "callout", propSchema: { icon: { default: "💡" } }, content: "inline" } as const, {
  render: ({ block, contentRef }) => <div className="callout"><span contentEditable={false} className="ic">{block.props.icon || "💡"}</span><div ref={contentRef} className="kids" /></div>,
});
const Mention = createReactInlineContentSpec({ type: "mention", propSchema: { id: { default: "" }, title: { default: "" } }, content: "none" } as const, {
  render: ({ inlineContent: c }) => <a role="link" className="mention" onClick={(e) => { e.preventDefault(); send({ t: "open", id: c.props.id }); }}>{c.props.title || "Untitled"}</a>,
});
/** An inline Notion rich_text item the editor does not edit (equation, user/date mention): its JSON, shown as its text. */
const Rt = createReactInlineContentSpec({ type: "rt", propSchema: { item: { default: "{}" } }, content: "none" } as const, { render: ({ inlineContent: c }) => <span className="rt">{String(JSON.parse(c.props.item).plain_text ?? "")}</span> });
/** A sketch is a canvas, a database or page a card, an equation its source; the rest says what it is. Drawing writes the strokes back into the block. */
/** A link as a titled card (host + readable path, Open). YouTube and Vimeo load their player only after a tap, so nothing third-party loads on its own. */
const player = (u: URL): string | null => {
  const h = u.hostname.replace(/^www\./, ""), id = h === "youtu.be" ? u.pathname.slice(1) : /(^|\.)youtube\.com$/.test(h) ? (u.searchParams.get("v") ?? u.pathname.split("/").pop() ?? "") : "";
  if (/^[\w-]{6,20}$/.test(id)) return `https://www.youtube-nocookie.com/embed/${id}?autoplay=1`;
  const m = /(^|\.)vimeo\.com$/.test(h) ? u.pathname.match(/(\d+)\s*$/) : null; return m ? `https://player.vimeo.com/video/${m[1]}?autoplay=1` : null;
};
const LinkCard = ({ url, title }: { url: string; title: string }) => {
  const [on, setOn] = useState(false); let u: URL; try { u = new URL(url); } catch { return <div className="opaque" contentEditable={false}><span className="card">{url}</span></div>; } // error-ok: render fallback, not a message
  const src = player(u), host = u.hostname.replace(/^www\./, ""), path = linkWords(u);
  return <div className="opaque linkcard" data-opaque="link" contentEditable={false}>
    {on && src ? <iframe src={src} title={title || host} allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" style={{ width: "100%", aspectRatio: "16/9", border: 0, borderRadius: 6 }} /> : null}
    <div className="lc"><span className="card"><b>{title || host}</b> {title ? host : path.slice(0, 80)}</span>
      {src && !on ? <button type="button" onClick={() => setOn(true)}>Load video</button> : null}<a href={url} target="_blank" rel="noopener noreferrer">Open</a></div></div>;
};
/** The app can show a database (`more` offers one). */
let databases = false;
/** A block the page only names. A database in it (a toggle, a column) is a button: the app opens it as a page. */
const Card = ({ b }: { b: Block }) => {
  const dbs = [...walk([b])].filter(isDb), kind = b.type.replace(/_/g, " "), name = (x: Block) => String((x as unknown as Record<string, { title?: string } | undefined>)[x.type]?.title ?? "");
  if (!dbs.length) return <span className="card">{`${name(b) || kind} (${kind})`}</span>;
  return <>{dbs.map((d) => databases ? <button key={d.id} type="button" className="db" onClick={() => send({ t: "open", id: d.id })}>▦ {name(d) || "Database"}</button> : <span key={d.id} className="card">{name(d) || "Database"}</span>)}</>;
};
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
    const href = String(p.url ?? p.external?.url ?? p.file?.url ?? "");
    if (/^https?:\/\//i.test(href) && ["bookmark", "embed", "video", "link_preview", "file", "pdf", "audio"].includes(b.type)) return <LinkCard url={href} title={words(p.caption)} />;
    return <div className="opaque" data-opaque={b.type} contentEditable={false}>{b.type === "equation" ? <code>{p.expression ?? ""}</code> : <Card b={b as unknown as Block} />}</div>;
  },
});
/** BlockNote's file/video/audio blocks would show a pasted URL as a bare file row and have no Notion shape here: a URL is a link card instead. */
const omitFiles = (s: typeof defaultBlockSpecs) => { const { file: _f, video: _v, audio: _a, ...rest } = s; return rest; };
const schema = BlockNoteSchema.create({ blockSpecs: { ...omitFiles(defaultBlockSpecs), callout: Callout(), opaque: Opaque() }, inlineContentSpecs: { ...defaultInlineContentSpecs, mention: Mention, rt: Rt } });
type Ed = typeof schema.BlockNoteEditor;

/** Messages can arrive before React has mounted the editor (the app answers the page's load at once): they wait here. */
let handle: ((m: AppToEditor) => void) | null = null;
const early: AppToEditor[] = [];
const hear = (e: MessageEvent) => { const m = (typeof e.data === "string" ? JSON.parse(e.data) : e.data) as AppToEditor | undefined; if (m && m.v === V) (handle ? handle(m) : early.push(m)); };
window.addEventListener("message", hear); document.addEventListener("message", hear as never);

const App = () => {
  const [again, setAgain] = useState<{ n: number; doc?: BN[] }>({ n: 0 }); // a page cut at a database starts over with what stands before it, so undo can't bring the rest back twice
  const editor = useCreateBlockNote({ schema, ...(again.doc ? { initialContent: again.doc as never } : {}), uploadFile: (f: File) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => no(r.error); r.readAsDataURL(f); }) }, [again]);
  const [state, set] = useState({ editable: true, dark: false }), pages = useRef<PageRef[]>([]), more = useRef<MenuBlock[]>([]), origin = useRef<Origin>(new Map()), quiet = useRef(false), begun = useRef(false), root = useRef<HTMLDivElement>(null);
  const show = (blocks: Block[]) => { quiet.current = true; origin.current = new Map(); editor.transact((tr) => { tr.setMeta("addToHistory", false); /* undo must not empty a note that was just opened, or take back what another device wrote */ editor.replaceBlocks(editor.document, (blocks.length ? toBN(blocks, origin.current) : [{ type: "paragraph" }]) as never); }); setTimeout(() => { quiet.current = false; }); };
  const tell = () => { const doc = editor.document as unknown as BN[], blocks = fromBN(doc, origin.current), one = doc.length === 1 && doc[0].type === "paragraph" && !(doc[0].content as unknown[])?.length && !origin.current.has(doc[0].id); send({ t: "change", blocks: one ? [] : blocks }); };
  const start = (blocks: Block[]) => {
    const first = !begun.current; begun.current = true;
    const from: Origin = new Map(); quiet.current = true;
    if (!first || !begin(editor, blocks, from)) return show(blocks);
    origin.current = from; quiet.current = false; tell(); // the letters typed before now go to the app
  };
  /** A database stands on its own between two pages of text: the app gets the blocks with it after the caret's block (in place of an empty one), and a line to write on under it. */
  const split = (db: Block) => {
    let top = editor.getTextCursorPosition().block; for (let up = editor.getParentBlock(top); up; up = editor.getParentBlock(top)) top = up;
    const doc = editor.document as unknown as BN[], blocks = fromBN(doc, origin.current), i = doc.findIndex((b) => b.id === top.id), empty = top.type === "paragraph" && !(top.content as unknown[]).length && !top.children.length;
    const before = blocks.slice(0, empty ? i : i + 1), after = blocks.slice(i + 1);
    send({ t: "split", blocks: [...before, db, ...(after.length ? after : [make("paragraph")])] });
    origin.current = new Map(); setAgain((a) => ({ n: a.n + 1, doc: before.length ? toBN(before, origin.current) : [{ id: newId(), type: "paragraph" }] }));
  };
  useEffect(() => { if (again.n) { editor.setTextCursorPosition(editor.document[editor.document.length - 1], "end"); editor.focus(); } }, [again, editor]);
  const theme = (css: string) => { let s = document.getElementById("utopia-theme"); if (!s) { s = document.createElement("style"); s.id = "utopia-theme"; document.head.append(s); } s.textContent = css; };
  useEffect(() => {
    const on = (m: AppToEditor) => {
      if (m.t === "hello") send({ t: "ready" });
      else if (m.t === "init") { pages.current = m.pages; more.current = m.more ?? []; databases = more.current.some((x) => x.block.type === "child_database"); theme(m.css); set({ editable: m.editable, dark: m.dark }); start(m.blocks); }
      else if (m.t === "set") show(m.blocks); else if (m.t === "css") { theme(m.css); set((s) => ({ ...s, dark: m.dark })); } else if (m.t === "pages") pages.current = m.pages;
      else if (m.t === "editable") set((s) => ({ ...s, editable: m.value }));
      else if (m.t === "focus") { const d = editor.document; editor.setTextCursorPosition(m.at === "start" ? d[0] : d[d.length - 1], m.at); editor.focus(); }
    };
    handle = on; early.splice(0).forEach(on);
    return () => { handle = null; };
  }, [editor]);
  useEffect(() => { // the page may be split in chunks: each tells the app how tall its text is
    const el = root.current!; let last = 0;
    // An open block/colour menu lives in this frame and is clipped by it: grow the frame to the lowest open menu so it is never cropped (the app shrinks it back when the menu closes).
    // Growing the frame makes the menu re-place itself (flip top/bottom), which moved the measure back and forth without end and froze the page: while a menu is open the height only grows (capped), and measuring runs at most once per frame.
    let raf = 0;
    const measure = () => { raf = 0; const base = Math.ceil(el.getBoundingClientRect().height); let px = base, menus = 0; document.querySelectorAll("[class*=Menu-dropdown]").forEach((m) => { const r = m.getBoundingClientRect(); if (!r.height) return; menus++; px = Math.max(px, Math.ceil(r.bottom + window.scrollY) + 8); }); px = Math.min(px, base + 700); if (menus) px = Math.max(px, last); if (px !== last) { last = px; send({ t: "height", px }); } };
    const tell = () => { if (!raf) raf = requestAnimationFrame(measure); };
    const ro = new ResizeObserver(tell), mo = new MutationObserver(tell);
    ro.observe(el); mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["style"] }); return () => { ro.disconnect(); mo.disconnect(); cancelAnimationFrame(raf); };
  }, []);
  /** The caret at the document's start or end hands focus to the neighbouring chunk of the page (the app decides whether there is one). */
  /** Undo with nothing of the page's own left goes to the app: it takes back a database just put in. */
  const undo = (e: React.KeyboardEvent) => {
    if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "z") return;
    e.preventDefault(); e.stopPropagation(); if (!editor.undo()) send({ t: "undo" });
  };
  const keys = (e: React.KeyboardEvent) => {
    const sel = editor.prosemirrorState.selection, d = editor.document, cur = editor.getTextCursorPosition().block, dir = ["ArrowUp", "ArrowLeft", "Backspace"].includes(e.key) ? "prev" : ["ArrowDown", "ArrowRight"].includes(e.key) ? "next" : null;
    if (!dir || !sel.empty || cur.children.length) return;
    const first = cur.id === d[0].id, last = cur.id === d[d.length - 1].id, off = sel.$from.parentOffset, size = sel.$from.parent.content.size;
    if ((dir === "prev" && first && off === 0 && (e.key !== "Backspace" || d.length === 1)) || (dir === "next" && last && off === size)) { e.preventDefault(); send({ t: "edge", dir }); }
  };
  const slash = async (q: string) => {
    const own = getDefaultReactSlashMenuItems(editor), mine = more.current.map((m) => ({ title: m.title, subtext: m.about, aliases: m.words, group: "Basic blocks", onItemClick: () => {
      const b = { ...structuredClone(m.block), id: newId() }; if (b.type === "child_database") split(b); else insertOrUpdateBlockForSlashMenu(editor, toBN([b], origin.current)[0] as never);
    } })), at = own.findLastIndex((x) => x.group === "Basic blocks") + 1;
    return filterSuggestionItems([...own.slice(0, at), ...mine, ...own.slice(at)], q);
  };
  const at = async (q: string) => pages.current.filter((p) => p.title.toLowerCase().includes(q.toLowerCase())).slice(0, 8).map((p) => ({ title: p.title || "Untitled", onItemClick: () => editor.insertInlineContent([{ type: "mention", props: { id: p.id, title: p.title || "Untitled" } }, " "] as never) }));
  return <div ref={root} onKeyDownCapture={(e) => { undo(e); keys(e); }} onFocus={() => send({ t: "caret", on: true })} onBlur={() => send({ t: "caret", on: false })}><BlockNoteView editor={editor} theme={state.dark ? "dark" : "light"} editable={state.editable} slashMenu={false}
    onChange={() => { if (begun.current && !quiet.current) tell(); }}>
    <SuggestionMenuController triggerCharacter="/" getItems={slash} /><SuggestionMenuController triggerCharacter="@" getItems={at} /><SuggestionMenuController triggerCharacter="[[" getItems={at} /></BlockNoteView></div>;
};
createRoot(document.getElementById("root")!).render(<App />);
