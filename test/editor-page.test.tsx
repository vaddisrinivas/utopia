// @vitest-environment jsdom
// The whole editor page (packages/editor/web.tsx) as the app loads it: messages in, keys and the `/` menu, messages out.
import { act } from "@testing-library/react";
import { beforeAll, beforeEach, expect, it } from "vitest";
import type { Block } from "@utopia/blocks/notion";
import { fromSlash, make, menuBlocks, plainOf } from "@utopia/blocks/editor";
import { EditorToApp } from "@utopia/editor/contract";

const out: { t: string; blocks?: Block[] }[] = [], say = (s: string) => ({ Database: "Datenbank", Board: "Tafel" })[s] ?? s;
const wait = (ms = 60) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const tell = async (m: object) => { act(() => void window.dispatchEvent(new MessageEvent("message", { data: { v: 1, ...m } }))); await wait(); };
const init = (blocks: Block[]) => tell({ t: "init", blocks, editable: true, dark: false, css: "", pages: [], more: menuBlocks(say, true) });
type View = { state: { selection: { from: number; to: number }; doc: { textContent: string }; tr: { insertText(s: string): unknown } }; dispatch(tr: unknown): void; someProp(n: string, f: (h: (...a: unknown[]) => unknown) => unknown): unknown };
const pm = () => document.querySelector(".ProseMirror") as HTMLElement & { editor: { view: View; commands: { setTextSelection(n: number): void; focus(): void } } };
const type = async (s: string) => { for (const ch of s) act(() => { const v = pm().editor.view, { from, to } = v.state.selection, plain = () => v.state.tr.insertText(ch); if (!v.someProp("handleTextInput", (f) => f(v, from, to, ch, plain))) v.dispatch(plain()); }); await wait(); };
const caret = (text: string) => act(() => { let at = 0; (pm().editor.view.state.doc as unknown as { descendants(f: (n: { isText: boolean; text?: string; nodeSize: number }, p: number) => void): void }).descendants((n, p) => { if (n.isText && n.text === text) at = p + n.nodeSize; }); pm().editor.commands.setTextSelection(at); });
const undo = async () => { act(() => void pm().dispatchEvent(new KeyboardEvent("keydown", { key: "z", metaKey: true, bubbles: true, cancelable: true }))); await wait(); };
const pick = async (query: string, name: string) => { await type(`/${query}`); await wait(200); const o = [...document.querySelectorAll("[role=option]")].find((x) => x.textContent?.includes(name)) as HTMLElement; expect(o, document.body.textContent ?? "").toBeTruthy(); act(() => o.click()); await wait(); };
const seen = (b: Block[] = []) => b.map((x) => (x.type === "paragraph" ? plainOf((x as unknown as { paragraph: { rich_text: [] } }).paragraph.rich_text) : x.type));

beforeAll(async () => {
  Object.assign(window, { ReactNativeWebView: { postMessage: (s: string) => out.push(JSON.parse(s)) }, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }) });
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  const box = () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) }) as DOMRect;
  Element.prototype.getBoundingClientRect = box; Range.prototype.getBoundingClientRect = box; Range.prototype.getClientRects = () => [] as never; Element.prototype.scrollIntoView = () => undefined; document.elementFromPoint = () => null;
  document.body.innerHTML = '<div id="root"></div>';
  await act(async () => { await import("@utopia/editor/web"); });
});
beforeEach(() => void (out.length = 0));

it("Database from the / menu, in the middle of a note: it goes to the app between the text, never as a card here, and undo hands it back", async () => {
  await init([make("paragraph", "above"), make("paragraph", "here"), make("paragraph", "below")]);
  caret("here"); out.length = 0;
  await pick("daten", "Datenbank");
  const cut = out.filter((m) => m.t === "split");
  expect(cut).toHaveLength(1);
  expect(EditorToApp.safeParse(cut[0]).success).toBe(true);
  expect(seen(cut[0].blocks)).toEqual(["above", "here", "child_database", "below"]);
  const db = (cut[0].blocks![2] as unknown as { child_database: { title: string; views: { name: string; type: string }[] } }).child_database;
  expect([db.title, ...db.views.map((v) => v.type)]).toEqual(["Datenbank", "table", "board", "list"]);
  expect(db.views[1].name).toBe("Tafel");
  expect(pm().textContent).toBe("abovehere");
  expect(document.querySelector(".opaque")).toBeNull();
  await type("!"); // still typed in, and only what is before the database is reported
  expect(seen(out.findLast((m) => m.t === "change")?.blocks)).toEqual(["above", "here!"]);
  await undo();
  expect(pm().textContent).toBe("abovehere");
  expect(out.some((m) => m.t === "undo")).toBe(false); // the letter went first
  await undo();
  expect(out.some((m) => m.t === "undo")).toBe(true);
});
it("in an empty note there is a line to write on under it", async () => {
  await init([]); // the page is open already: shown as a new document
  await tell({ t: "set", blocks: [] }); out.length = 0;
  await pick("daten", "Datenbank");
  expect(seen(out.find((m) => m.t === "split")?.blocks)).toEqual(["child_database", ""]);
});
it("a callout and a drawing still come from the same list, into the text", async () => {
  await tell({ t: "set", blocks: [make("paragraph", "x")] }); caret("x"); out.length = 0;
  await pick("highl", "Callout");
  expect(seen(out.findLast((m) => m.t === "change")?.blocks)).toContain("callout");
  expect(out.some((m) => m.t === "split")).toBe(false);
});
it("undo right after a note opened leaves the note alone", async () => {
  await tell({ t: "set", blocks: [make("paragraph", "kept")] });
  await undo(); await undo(); await undo();
  expect(pm().textContent).toBe("kept");
});
it("a database inside another block shows its name, and a tap asks the app to open it", async () => {
  const db = fromSlash("database", say);
  await tell({ t: "set", blocks: [{ ...make("toggle", "t"), children: [db], has_children: true } as Block] });
  expect(pm().textContent).toContain("Datenbank"); expect(pm().textContent).not.toContain("child database");
  const columns = { ...make("column_list"), children: [{ ...make("column"), children: [db] }] } as unknown as Block; // carried whole
  await tell({ t: "set", blocks: [columns] }); out.length = 0;
  act(() => (document.querySelector(".opaque button") as HTMLElement).click());
  expect(out).toContainEqual({ v: 1, t: "open", id: db.id });
});
