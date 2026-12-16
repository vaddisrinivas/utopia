// The Notes editor, built once into an inlined HTML page (scripts/build-editor.mts) and loaded the same way everywhere: an iframe on web, a WebView on iOS and Android, driven by
// 10tap-editor. Tiptap 3 (ProseMirror) supplies caret, selection, IME (Indic, CJK), RTL, undo and markdown shortcuts; this file adds what Notion's editor has on top: the `/` menu,
// the `[[` and `@` page picker, a drag handle, toggle and callout blocks, and `opaque`, one atom for every Notion block the editor has no node for (kept verbatim, ADR 0073).
// 10tap's prebuilt web entry carries its own copy of Tiptap and ProseMirror: its sources are imported instead, so the page has one copy (extensions must share it).
// @ts-expect-error TS5097: the package exports its source files under src/*, with the extension
import BridgeExtension from "@10play/tentap-editor/src/bridges/base.ts";
// @ts-expect-error TS5097
import { TenTapStartKit } from "@10play/tentap-editor/src/bridges/StarterKit.ts";
// @ts-expect-error TS5097
import { useTenTap } from "@10play/tentap-editor/src/web/useTenTap.tsx";
import { EditorContent } from "@tiptap/react";
import { Node as PMNode, mergeAttributes, Extension, type Editor } from "@tiptap/core";
import CodeBlock from "@tiptap/extension-code-block";
import DragHandle from "@tiptap/extension-drag-handle";
import HorizontalRule from "@tiptap/extension-horizontal-rule";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import Suggestion from "@tiptap/suggestion";
// @ts-expect-error TS5097
import { boot, sendMessage } from "@10play/tentap-editor/src/web/runtime.ts";
import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { PAGES, OPEN, EDGE, HEIGHT, type PageRef } from "./protocol";
import { slashItems, type Slash } from "../blocks/editor";
import { parseSketch, sketchText, strokePath, SKETCH_H, SKETCH_W } from "../blocks/richtext";

const h = (tag: string, attrs: Record<string, string> = {}, ...kids: (string | Node | HTMLElement)[]) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  for (const k of kids) el.append(k as string);
  return el;
};
const BLOCK = ["paragraph", "heading", "listItem", "taskItem", "blockquote", "codeBlock", "toggle", "callout", "horizontalRule"];
/** Every block node keeps its Notion id and the block's other fields, so an untouched block comes back as it went in (packages/blocks/tiptapDoc.ts). */
const Keep = Extension.create({ name: "keep", addGlobalAttributes: () => [{ types: BLOCK, attributes: { bid: { default: null, rendered: false }, meta: { default: null, rendered: false } } }] });

const Toggle = PMNode.create({
  name: "toggle", group: "block", content: "paragraph block*", defining: true,
  addAttributes: () => ({ open: { default: true, rendered: false } }),
  parseHTML: () => [{ tag: "div[data-toggle]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-toggle": "" }), 0],
  addNodeView: () => ({ node, getPos, editor }) => {
    const dom = h("div", { "data-toggle": "", "data-open": String(node.attrs.open) }), btn = h("button", { type: "button", contenteditable: "false", "aria-label": "Toggle" }, node.attrs.open ? "▾" : "▸"), contentDOM = h("div", { class: "kids" });
    btn.onclick = () => { const p = getPos(); if (p !== undefined) editor.view.dispatch(editor.state.tr.setNodeAttribute(p, "open", !node.attrs.open)); };
    dom.append(btn, contentDOM);
    return { dom, contentDOM };
  },
});
const Callout = PMNode.create({
  name: "callout", group: "block", content: "paragraph block*", defining: true,
  addAttributes: () => ({ icon: { default: "💡" } }),
  parseHTML: () => [{ tag: "div[data-callout]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes({ "data-callout": "" }, HTMLAttributes), 0],
  addNodeView: () => ({ node }) => { const dom = h("div", { "data-callout": "" }, h("span", { contenteditable: "false", class: "ic" }, node.attrs.icon ?? "💡")), contentDOM = h("div", { class: "kids" }); dom.append(contentDOM); return { dom, contentDOM }; },
});
const Mention = PMNode.create({
  name: "mention", group: "inline", inline: true, atom: true, selectable: true,
  addAttributes: () => ({ id: { default: "" }, title: { default: "" } }),
  parseHTML: () => [{ tag: "a[data-mention]" }],
  renderHTML: ({ node }) => ["a", { "data-mention": node.attrs.id, role: "link", class: "mention" }, node.attrs.title || "Untitled"],
  addNodeView: () => ({ node }) => { const dom = h("a", { role: "link", class: "mention", "data-mention": node.attrs.id }, node.attrs.title || "Untitled"); dom.onclick = (e) => { e.preventDefault(); sendMessage({ type: OPEN, payload: node.attrs.id } as never); }; return { dom }; },
});
/** An inline Notion rich_text item the editor does not edit (equation, user/date mention): its JSON, shown as its text. */
const Rt = PMNode.create({
  name: "rt", group: "inline", inline: true, atom: true,
  addAttributes: () => ({ item: { default: "{}" } }),
  renderHTML: ({ node }) => ["span", { class: "rt" }, (JSON.parse(node.attrs.item).plain_text as string) ?? ""],
});
/** A table is a grid, a sketch a canvas, a database or page a card; the rest says what it is. Edits to a sketch write its strokes back into the block. */
const Opaque = PMNode.create({
  name: "opaque", group: "block", atom: true, selectable: true,
  addAttributes: () => ({ block: { default: "{}" } }),
  parseHTML: () => [{ tag: "div[data-opaque]" }],
  renderHTML: ({ node }) => ["div", { "data-opaque": JSON.parse(node.attrs.block).type }],
  addNodeView: () => ({ node, getPos, editor }) => {
    const b = JSON.parse(node.attrs.block) as { type: string; [k: string]: any }, p = b[b.type] ?? {}, text = (rt: any[] = []) => rt.map((r) => r.plain_text ?? "").join("");
    const dom = h("div", { "data-opaque": b.type, contenteditable: "false" });
    const save = (next: any) => { const at = getPos(); if (at !== undefined) editor.view.dispatch(editor.state.tr.setNodeAttribute(at, "block", JSON.stringify(next))); };
    if (b.type === "table") {
      const t = h("table", { role: "table", "aria-label": "Table" });
      (b.children ?? []).forEach((r: any, i: number) => { const tr = h("tr"); for (const c of r.table_row?.cells ?? []) tr.append(h(i === 0 ? "th" : "td", {}, text(c))); t.append(tr); });
      dom.append(t);
    } else if (b.type === "code" && p.language === "sketch") {
      const ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg"), strokes = parseSketch(text(p.rich_text));
      svg.setAttribute("viewBox", `0 0 ${SKETCH_W} ${SKETCH_H}`); svg.setAttribute("aria-label", `Drawing, ${strokes.length} ${strokes.length === 1 ? "stroke" : "strokes"}`); svg.setAttribute("role", "img");
      const draw = (list: typeof strokes) => { svg.replaceChildren(...list.map((s) => { const e = document.createElementNS(ns, "path"); e.setAttribute("d", strokePath(s)); e.setAttribute("class", "stroke"); return e; })); };
      draw(strokes);
      let live: typeof strokes[number] | null = null;
      const at = (e: PointerEvent): [number, number] => { const r = svg.getBoundingClientRect(); return [Math.round(((e.clientX - r.left) / r.width) * SKETCH_W), Math.round(((e.clientY - r.top) / r.height) * SKETCH_H)]; };
      svg.onmousedown = (e) => e.preventDefault(); // no native drag or text selection while drawing
      svg.onpointerdown = (e) => { e.preventDefault(); svg.setPointerCapture(e.pointerId); live = { color: "ink", points: [at(e)] }; draw([...strokes, live]); };
      svg.onpointermove = (e) => { if (live) { live.points.push(at(e)); draw([...strokes, live]); } };
      svg.onpointerup = () => { if (!live) return; strokes.push(live); live = null; save({ ...b, [b.type]: { ...p, rich_text: [{ type: "text", text: { content: sketchText(strokes), link: null }, plain_text: sketchText(strokes), annotations: { bold: false, italic: false, strikethrough: false, underline: false, code: false, color: "default" }, href: null }] } }); };
      const clear = h("button", { type: "button", "aria-label": "Clear the drawing" }, "Clear"); clear.onclick = () => save({ ...b, [b.type]: { ...p, rich_text: [] } });
      dom.append(svg, clear);
    } else if (b.type === "image") dom.append(h("img", { src: (p.external ?? p.file)?.url ?? "", alt: "Image" }));
    else if (b.type === "equation") dom.append(h("code", {}, p.expression ?? ""));
    else dom.append(h("span", { class: "card" }, `${p.title ?? b.type.replace(/_/g, " ")} (${b.type.replace(/_/g, " ")})`));
    return { dom, stopEvent: (e: Event) => /^(pointer|mouse|touch)/.test(e.type) }; // the sketch draws with these; a drag handle moves the block
  },
});

/** A floating list for a Suggestion: arrows and Enter pick, Escape closes. Items are `{label}`; the page and slash menus differ only in what they list and do. */
function menu<T extends { id: string }>(label: string, name: (i: T) => string, hint: (i: T) => string | undefined) {
  let el: HTMLElement | null = null, items: T[] = [], at = 0, pick: (i: T) => void = () => undefined;
  const draw = (rect: (() => DOMRect | null) | null | undefined) => {
    if (!el) return;
    el.replaceChildren(...(items.length ? items.map((it, i) => { const o = h("div", { role: "option", "aria-label": name(it), "aria-selected": String(i === at) }, h("span", {}, name(it)), h("small", {}, hint(it) ?? "")); o.onmousedown = (e) => { e.preventDefault(); pick(it); }; return o; }) : [h("div", { class: "none" }, "No results")]));
    const r = rect?.(); if (r) { el.style.left = `${Math.max(8, r.left)}px`; el.style.top = `${r.bottom + 4 + scrollY}px`; }
  };
  return { onStart: (p: any) => { el = h("div", { role: "listbox", "aria-label": label, class: "menu" }); document.body.append(el); items = p.items; at = 0; pick = (i) => p.command(i); draw(p.clientRect); },
    onUpdate: (p: any) => { items = p.items; at = Math.min(at, Math.max(0, items.length - 1)); pick = (i) => p.command(i); draw(p.clientRect); },
    onKeyDown: ({ event }: { event: KeyboardEvent }) => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") { at = (at + (event.key === "ArrowDown" ? 1 : items.length - 1)) % Math.max(1, items.length); draw(null); return true; }
      if ((event.key === "Enter" || event.key === "Tab") && items[at]) { pick(items[at]); return true; }
      return false;
    }, onExit: () => { el?.remove(); el = null; } };
}
const sugg = (editor: Editor, o: Record<string, unknown>) => Suggestion({ editor, ...o, pluginKey: new PluginKey(String(o.pluginKey)) } as never);

/** Slash item -> the Tiptap command that makes it (the item's block replaces the `/…` the user typed). */
const make = (ed: Editor, s: Slash) => {
  const c = ed.chain().focus() as any;
  switch (s.type) {
    case "paragraph": return c.setParagraph().run();
    case "heading_1": case "heading_2": case "heading_3": return c.setHeading({ level: Number(s.type.slice(-1)) as 1 }).run();
    case "bulleted_list_item": return c.toggleBulletList().run();
    case "numbered_list_item": return c.toggleOrderedList().run();
    case "to_do": return c.toggleTaskList().run();
    case "quote": return c.toggleBlockquote().run();
    case "code": return s.extra?.language === "sketch" ? c.insertContent({ type: "opaque", attrs: { block: JSON.stringify({ object: "block", id: crypto.randomUUID().replace(/-/g, "").slice(0, 16), type: "code", code: { rich_text: [], language: "sketch", caption: [] }, has_children: false, archived: false }) } }).run() : c.toggleCodeBlock().run();
    case "divider": return c.setHorizontalRule().run();
    case "toggle": case "callout": return c.insertContent({ type: s.type, content: [{ type: "paragraph" }] }).run();
    default: return c.insertContent({ type: "opaque", attrs: { block: JSON.stringify({ object: "block", id: crypto.randomUUID().replace(/-/g, "").slice(0, 16), type: s.type, [s.type]: s.type === "equation" ? { expression: "x^2" } : ({ ...s.extra } as object), has_children: false, archived: false }) } }).run();
  }
};
const Utopia = Extension.create({
  name: "utopia",
  addStorage: () => ({ pages: [] as PageRef[] }),
  addKeyboardShortcuts() { // the caret at the document's start or end hands focus to the neighbouring chunk of the page (the app decides whether there is one)
    const ed = this.editor, edge = (dir: "prev" | "next") => { sendMessage({ type: EDGE, payload: dir } as never); return true; };
    const at = (dir: "prev" | "next") => { const { selection: s, doc } = ed.state; return s.empty && (dir === "prev" ? s.from <= 1 : s.to >= doc.content.size - 1); };
    const emptyEnd = () => { const { $from } = ed.state.selection; return at("next") && $from.parent.type.name === "paragraph" && $from.parent.content.size === 0 && ed.state.doc.childCount > 1; };
    return { ArrowUp: () => at("prev") && edge("prev"), ArrowLeft: () => at("prev") && edge("prev"), Backspace: () => at("prev") && ed.state.doc.firstChild?.content.size === 0 && edge("prev"), ArrowDown: () => at("next") && edge("next"), ArrowRight: () => at("next") && edge("next"), Enter: () => emptyEnd() && edge("next") };
  },
  addProseMirrorPlugins() {
    const ed = this.editor, pages = (q: string) => ((ed.storage as any).utopia.pages as PageRef[]).filter((p) => p.title.toLowerCase().includes(q.toLowerCase())).slice(0, 8);
    const link = ({ editor, range, props }: any) => { editor.chain().focus().deleteRange(range).insertContent([{ type: "mention", attrs: { id: props.id, title: props.title || "Untitled" } }, { type: "text", text: " " }]).run(); };
    const page = (char: string, pk: string) => sugg(ed, { pluginKey: pk, char, allowSpaces: true, allowedPrefixes: null, items: ({ query }: { query: string }) => pages(query), command: link, render: () => menu<PageRef>("Pages", (i) => i.title || "Untitled", () => undefined) });
    return [
      sugg(ed, { pluginKey: "slash", char: "/", allowedPrefixes: [" "], startOfLine: false, items: ({ query }: { query: string }) => slashItems(query), command: ({ editor, range, props }: any) => { editor.chain().focus().deleteRange(range).run(); make(editor, props); }, render: () => menu<Slash>("Blocks", (i) => i.label, (i) => i.hint) }),
      page("[[", "pages"), page("@", "at"),
    ];
  },
});
/** The selection bar: while a selection spans two or more top-level blocks, a floating toolbar shows how many and what to do with them (Duplicate, Delete, Indent, Outdent, clear). It is gone with the selection. */
const SelectionBar = Extension.create({
  name: "selbar",
  addProseMirrorPlugins() {
    const ed = this.editor;
    let el: HTMLElement | null = null;
    const span = () => { const { from, to, empty } = ed.state.selection, at: { from: number; to: number }[] = []; if (!empty) ed.state.doc.forEach((n, o) => { if (o < to && o + n.nodeSize > from) at.push({ from: o, to: o + n.nodeSize }); }); return at; };
    const nest = (up: boolean) => { const c = ed.commands as any; return up ? c.liftListItem("listItem") || c.liftListItem("taskItem") || c.lift("blockquote") : c.sinkListItem("listItem") || c.sinkListItem("taskItem"); };
    const act: Record<string, () => void> = {
      Duplicate: () => { const r = span(), a = r[0].from, z = r[r.length - 1].to, copy = ed.state.doc.slice(a, z).content.toJSON() as { attrs?: { bid?: string | null } }[]; ed.chain().focus().insertContentAt(z, copy.map((n) => (n.attrs ? { ...n, attrs: { ...n.attrs, bid: null } } : n))).run(); },
      Delete: () => { const r = span(); ed.chain().focus().deleteRange({ from: r[0].from, to: r[r.length - 1].to }).run(); },
      Indent: () => void nest(false), Outdent: () => void nest(true),
      "Clear selection": () => void ed.commands.setTextSelection(ed.state.selection.to),
    };
    const draw = () => {
      const n = span().length;
      if (n < 2) { el?.remove(); el = null; return; }
      if (!el) { el = h("div", { role: "toolbar", "aria-label": "Selected blocks", class: "selbar" }); document.body.append(el); }
      el.replaceChildren(h("span", {}, `${n} selected`), ...Object.keys(act).map((k) => { const b = h("button", { type: "button", "aria-label": k }, k === "Clear selection" ? "✕" : k); b.onmousedown = (e) => { e.preventDefault(); act[k](); }; return b; }));
    };
    return [new Plugin({ view: () => ({ update: draw, destroy: () => el?.remove() }) })];
  },
});
const grip = () => { const el = h("div", { class: "grip", role: "button", "aria-label": "Drag to move" }, "⋮⋮"); return el; };

const pages = new BridgeExtension<object, object, { type: string; payload?: PageRef[] }>({
  forceName: "utopia",
  onBridgeMessage: (editor, m) => { if (m.type === PAGES) { (editor.storage as any).utopia.pages = m.payload ?? []; return true; } return false; },
});
function App() {
  const editor = useTenTap({ bridges: [...TenTapStartKit, pages], tiptapOptions: { extensions: [Keep, CodeBlock, HorizontalRule, Toggle, Callout, Mention, Rt, Opaque, Utopia, SelectionBar, DragHandle.configure({ render: grip })] } });
  useEffect(() => { // the page may be split in chunks: each tells the app how tall its text is
    const root = document.querySelector(".ProseMirror"); if (!root) return;
    let last = 0; const ro = new ResizeObserver(() => { const h = Math.ceil(root.getBoundingClientRect().height); if (h !== last) { last = h; sendMessage({ type: HEIGHT, payload: h } as never); } });
    ro.observe(root); return () => ro.disconnect();
  }, [editor]);
  return <EditorContent editor={editor} className="tentap-root" />;
}
boot().whenConfigured(() => createRoot(document.getElementById("root")!).render(<App />)); // web loads this page as a file: the app's boot config arrives after it (native inlines it)
