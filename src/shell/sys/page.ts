// Home's page of blocks (ADR 0060) as a capability: what apps/system/start.utopia.json draws on its GridLayout (ADR 0079) and the ops behind its Edit mode buttons.
// The page itself is packages/device/page.ts; every change is a function from a page to a page (packages/blocks/page.ts), so each has Undo for the editing session.
import { router } from "expo-router";
import { Linking } from "react-native";
import { SPAN, did, fresh, insert, move, redo, remove, resize, undo, type Block, type Hist, type Page, type Size } from "@utopia/blocks/page";
import { library } from "@utopia/device/device";
import { nothingYet, rowsOf } from "@utopia/device/home";
import type { UtopiaPackage } from "@utopia/runtime/package";
import { page, templates } from "@utopia/device/page";
import { offers } from "@utopia/device/widgets";
import { showsWidget } from "@utopia/device/modes";
import { holds } from "@utopia/device/workspace";
import { newId } from "@utopia/util/id";
import { ops, provide } from "../capabilities";
import { localize, nm, w } from "../strings/localize";
import { tile } from "./kit";

let editing = false, hist: Hist = fresh(), typed = ""; // `typed`: whose words the last Undo step is about
const SHAPE: Record<Size, string> = { s: "square-small", m: "rectangle-outline", l: "square-outline", xl: "table-large" }; // a size drawn as an icon
const SIZES: Size[] = ["s", "m", "l", "xl"], one = <T>(on: unknown, x: T) => (on ? [x] : []);
const offer = (b: Block) => (b.type === "widget" ? offers().find((o) => o.app === b.app && o.widget.id === b.widget) : undefined);
const nameOf = (b: Block) => (b.type === "widget" ? offer(b)?.widget.title ?? b.widget : b.type === "heading" || b.type === "text" || b.type === "quote" ? b.text || b.type : b.type);

/** Whether Home is being edited: the grid shows its real widgets then, and every app's icon (so it can be moved or removed). */
export const isEditing = () => editing;
type Part = { id: string; component: string; variant?: string; child?: string; text?: unknown; action?: { event?: { name?: string } } };
/** The app's own first thing to do: the label of its button that adds a main record (its `new` event), else of its first primary button that adds something, else its first primary button (chosen in the file's words, shown in yours). */
export function firstAction(pkg: UtopiaPackage): string | undefined {
  const parts = (p: UtopiaPackage) => p.messages.flatMap((m) => ((m as { createSurface?: { components?: Part[] } }).createSurface?.components ?? []));
  const own = parts(pkg), text = (c: Part) => own.find((x) => x.id === c.child)?.text;
  const worded = own.filter((c) => c.component === "Button" && typeof text(c) === "string"), primary = worded.filter((c) => c.variant === "primary");
  const adds = (x: Part) => /^(\+|(new|add)\b)/i.test(text(x) as string);
  const c = worded.find((x) => x.action?.event?.name === "new" && adds(x)) ?? primary.find(adds) ?? primary[0];
  const shown = c && parts(localize(pkg)).find((x) => x.id === c.child)?.text;
  return typeof shown === "string" ? shown : undefined;
}
/** A widget whose app has nothing of yours yet says the one thing to do first instead of a 0. */
const first = (b: Block) => {
  const app = !editing && b.type === "widget" && b.app !== "yours" ? library.get(b.app) : null, label = app && nothingYet(app) ? firstAction(app) : undefined;
  return app && label ? [{ app: app.utopia.id, name: nm(app), label, ...tile(app) }] : [];
};

const shown = (b: Block) => editing || b.type !== "widget" || (showsWidget(b.app) && (!library.get(b.app) || holds(b.app))); // the mode on may hide widgets, and the open workspace shows its own apps' only; Edit mode shows all
/** A block as the grid draws it: its cell, and one list per kind of part (a part is drawn when its list has an entry; `edit`/`show` split by mode). */
export const view = (b: Block, top = true): Record<string, unknown> => {
  const text = b.type === "heading" || b.type === "text" || b.type === "quote" ? { id: b.id, text: b.text, quote: `> ${b.text}` } : null, said = !editing && b.id === "d-today" && text?.text === "Today" ? { ...text, text: w("Today") } : text, mode = (x: object | null) => ({ edit: one(editing && x, x), show: one(!editing && x, x) });
  return {
    id: b.id, kind: b.type, label: nameOf(b), ...(b.type === "widget" ? SPAN[b.size] : {}), full: b.type !== "widget", top,
    first: first(b),
    widget: b.type === "widget" && !first(b).length ? [{ app: b.app, widget: b.widget, size: b.size }] : [],
    heading: mode(b.type === "heading" ? said : null), text: mode(b.type === "text" ? text : null), quote: mode(b.type === "quote" ? text : null),
    divider: one(b.type === "divider", {}),
    checklist: b.type === "checklist" ? [{ id: b.id, title: b.title ?? "", titled: one(b.title, { title: b.title }), items: b.items.map((i) => ({ block: b.id, id: i.id, text: i.text, done: !!i.done, ...mode({ block: b.id, id: i.id, text: i.text, done: !!i.done }) })), add: one(editing, { id: b.id }) }] : [],
    links: b.type === "links" ? [{ id: b.id, items: b.items.map((l) => ({ id: l.id, label: l.label, to: l.to })), add: one(editing, { id: b.id }) }] : [],
    list: b.type === "list" ? [{ empty: one(!rows(b).length, {}), rows: rows(b) }] : [],
    columns: b.type === "columns" ? [{ cells: b.columns.map((col) => ({ items: col.filter(shown).map((x) => view(x, false)) })) }] : [],
  };
};
const rows = (b: Extract<Block, { type: "list" }>) => rowsOf(b.app, b.list).filter((r) => !b.filter || r[b.filter.field] === b.filter.equals).slice(0, b.max ?? 5).map((r) => ({ to: `/app/${encodeURIComponent(b.app)}`, text: String(r[b.field] ?? "") }));

provide("page", "Home's page of blocks: its cells for the grid (widgets and Home's own blocks), whether Edit mode is on, what Undo and Redo hold, the widgets and templates to add", () => {
  const pg = page.get(), all = offers();
  return {
    editing, undoable: hist.past.length > 0, redoable: hist.future.length > 0,
    editOn: one(editing, {}), editOff: one(!editing, {}), blocks: pg.filter(shown).map((b) => view(b)), empty: one(!pg.length, {}),
    apps: [...new Set(all.map((o) => o.app))].map((app) => ({ app, name: all.find((o) => o.app === app)?.name ?? app, items: all.filter((o) => o.app === app).map((o) => ({ app, widget: o.widget.id, title: o.widget.title, sizes: o.widget.sizes.map((s) => ({ app, widget: o.widget.id, size: s, label: s.toUpperCase(), name: `${w("Add")} ${o.widget.title} ${s.toUpperCase()}`, shape: SHAPE[s] })) })) })),
    templates: templates.map((t) => ({ id: t.id, name: t.name })),
  };
}, { reset: () => { editing = false; hist = fresh(); } }); // leaving Home (not opening a screen over it) ends Edit mode, as before

/** One Undo step; `of` (the text being typed): more letters into the same one add no step. */
const change = (next: Page, of = "") => { if (!of || of !== typed) hist = did(hist, page.get()); typed = of; page.set(next); };
/** A widget added to Home's page (a custom one is `yours`), with Undo like any change. */
export const addWidget = (app: string, d: { id: string; sizes: Size[] }) => change(insert(page.get(), { id: newId(), type: "widget", app, widget: d.id, size: d.sizes[0] }));
const back = (r: { page: Page; hist: Hist } | null) => { if (r) { hist = r.hist; typed = ""; page.set(r.page); } };
/** Applies `f` to the block `id`, which may sit in a column: the page with that block changed. */
const patch = (pg: Page, id: string, f: (b: Block) => Block): Page => pg.map((b) => (b.id === id ? f(b) : b.type === "columns" ? { ...b, columns: b.columns.map((col) => patch(col, id, f)) } : b));
const fresh2 = (type: string): Block => {
  const id = newId();
  switch (type) {
    case "checklist": return { id, type, title: w("Checklist"), items: [{ id: newId(), text: "" }] };
    case "links": return { id, type, items: [] };
    case "divider": return { id, type };
    case "columns": return { id, type, columns: [[{ id: newId(), type: "text", text: "" }], [{ id: newId(), type: "text", text: "" }]] };
    case "list": return { id, type, app: library.all()[0]?.utopia.id ?? "", list: "", field: "title" };
    default: return { id, type: type as "text", text: "" };
  }
};
const index = (id: unknown) => page.get().findIndex((b) => b.id === id);
const sizes = (b: Block): Size[] => (b.type === "widget" ? offer(b)?.widget.sizes ?? SIZES : []);
type Items = Extract<Block, { type: "checklist" }>["items"];

ops("page", {
  edit: ["Turn Home's Edit mode on or off (Undo starts fresh each time)", "on:boolean", (a) => { editing = !!a.on; hist = fresh(); typed = ""; }],
  undo: ["Undo the last change to Home's page", "", () => back(undo(hist, page.get()))],
  redo: ["Redo the change Undo took back", "", () => back(redo(hist, page.get()))],
  move: ["Move a block to where another one is", "id:string to:string", (a) => change(move(page.get(), String(a.id), index(a.to)))],
  step: ["Move a block one place earlier (-1) or later (1)", "id:string by:number", (a) => { const at = index(a.id), pg = page.get(); if (at >= 0 && at + Number(a.by) >= 0 && at + Number(a.by) < pg.length) change(move(pg, String(a.id), at + Number(a.by))); }],
  size: ["Make a widget smaller (-1) or larger (1), among the sizes it offers", "id:string by:number", (a) => { const b = page.get().find((x) => x.id === a.id); if (b) change(resize(page.get(), b.id, Number(a.by) < 0 ? -1 : 1, sizes(b))); }],
  remove: ["Remove a block from Home's page (Undo brings it back)", "id:string", (a) => change(remove(page.get(), String(a.id)))],
  add: ["Add an app's widget at a size", "app:string widget:string size:string", (a) => change(insert(page.get(), { id: newId(), type: "widget", app: String(a.app), widget: String(a.widget), size: a.size as Size }))],
  block: ["Add one of Home's own blocks (heading, text, checklist, links, quote, divider, columns, list)", "type:string", (a) => { const b = fresh2(String(a.type)); change(insert(page.get(), b)); return view(b); }, "object"],
  template: ["Apply a Home template; `replace` swaps the page, which stays in its history", "id:string replace?:boolean", (a) => { hist = did(hist, page.get()); typed = ""; page.template(String(a.id), !!a.replace); }],
  text: ["Change a heading, text or quote block's words", "id:string text:string", (a) => change(patch(page.get(), String(a.id), (b) => ({ ...b, text: String(a.text) }) as Block), String(a.id))],
  item: ["Change a checklist item: its words, tick it (`done`) or flip its tick (`flip`)", "id:string item:string text?:string done?:boolean flip?:boolean", (a) => change(patch(page.get(), String(a.id), (b) => b.type !== "checklist" ? b : { ...b, items: b.items.map((i): Items[number] => (i.id === a.item ? { ...i, ...(a.text !== undefined ? { text: String(a.text) } : {}), ...(a.done !== undefined ? { done: !!a.done } : {}), ...(a.flip ? { done: !i.done } : {}) } : i)) }), a.text === undefined ? "" : String(a.item))],
  addItem: ["Add an empty item to a checklist", "id:string", (a) => change(patch(page.get(), String(a.id), (b) => (b.type === "checklist" ? { ...b, items: [...b.items, { id: newId(), text: "" }] } : b)))],
  addLink: ["Add a link to a links block", "id:string", (a) => change(patch(page.get(), String(a.id), (b) => (b.type === "links" ? { ...b, items: [...b.items, { id: newId(), label: w("Link"), to: "/" }] } : b)))],
  open: ["Open a link of Home's page: a route of Utopia, or a web address", "to:string", (a) => void (String(a.to).startsWith("/") ? router.push(String(a.to) as never) : Linking.openURL(String(a.to)))],
});
