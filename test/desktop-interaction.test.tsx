// @vitest-environment jsdom
// R4 (ADR 0070, ADR 0073): shortcuts an app declares fire; a record dragged between apps moves through data.*; the clipboard round-trips rich text and an app item; Embed draws a view of another app, isolated.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Adapter, Doc } from "../spec/v3/storage";

const notes = JSON.parse(readFileSync("apps/notes.utopia.json", "utf8"));
vi.mock("@utopia/device/device", () => ({ library: { granted: () => true, narrow: (p: unknown) => p, get: (id: string) => (id === "notes" ? notes : id === "calendar" ? { name: "calendar", utopia: { id } } : undefined), all: () => [notes], data: (id: string) => (id === "notes" ? { pages: [{ id: "p0", title: "Welcome to Notes", body: "hi", at: "2026-12-12T08:00:00" }] } : undefined) } }));
vi.mock("@utopia/device/home", () => ({ widget: () => null, linked: (p: { utopia: { id: string } }) => (p.utopia.id === "calendar" ? { notes: { pages: [] } } : {}) })); // calendar may read notes (ADR 0129; test/embed-permission.test.tsx has the rule itself)

const { AppView } = await import("@utopia/core/AppView");
const { AppRuntime } = await import("@utopia/runtime/runtime");
const { CATALOG_ID } = await import("@utopia/runtime/package");
const { parseV1: parsePackage } = await import("./support/v1");
const { encode, decode, copy, paste } = await import("@utopia/core/clipboard");
const { dragProps, dropProps, moveRecord } = await import("@utopia/core/dnd");
const { clear, execute, offer, useStorage } = await import("@utopia/runtime/capabilities");
const { viewOf } = await import("@utopia/core/embed");
const { menuFor } = await import("@utopia/core/menus");
const { z } = await import("zod");

const app = (id: string, keys: unknown, components: unknown[], model: object = {}) => parsePackage({
  name: id, description: id, utopia: { v: 1, id, keys, actions: { add: [{ set: "/ui/ran", to: "add" }] } },
  messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { ui: { ran: "" }, ...model }, components } }],
});

describe("shortcuts and menus an app declares", () => {
  it("a declared shortcut runs the app's action, and the same declaration is its menu", async () => {
    const pkg = app("t", { "ctrl+e": { action: "add", label: "New note" } }, [{ id: "root", component: "Column", children: [] }]);
    const rt = new AppRuntime(pkg, undefined, { save: () => undefined, native: async () => undefined });
    render(<AppView runtime={rt} />);
    await act(async () => void fireEvent.keyDown(window, { key: "e", ctrlKey: true }));
    expect((rt.data as { ui: { ran: string } }).ui.ran).toBe("add");
    expect(menuFor(pkg.utopia.keys, false)).toEqual([{ label: "New note", shortcut: "Ctrl+E", action: "add" }]);
  });
});

const mem = (): Adapter & { t: Map<string, Doc> } => {
  const t = new Map<string, Doc>();
  const a: Adapter = { backend: "tinybase", setSchema: async () => {}, join: async () => ({ rows: [] }), subscribe: () => () => {}, close: async () => {}, tx: async (f) => f(mem()),
    get: async (c, id) => t.get(`${c}/${id}`), put: async (c, d) => void t.set(`${c}/${d.id}`, d), del: async (c, id) => void t.delete(`${c}/${id}`),
    query: async (c) => ({ rows: [...t].filter(([k]) => k.startsWith(`${c}/`)).map(([, d]) => d) }), aggregate: async () => 0, readFile: async () => new Uint8Array() };
  return Object.assign(a, { t });
};
describe("drag between two apps' views", () => {
  beforeEach(() => clear());
  it("the dragged row carries an app item; dropping it on the other app's view moves it through data.write then the source's remove action", async () => {
    const store = mem();
    useStorage(() => store, () => true);
    store.t.set("tasks/a", { id: "a", title: "Plan" });
    offer({ id: "todo.remove", perm: null, args: z.object({ id: z.string() }), run: async (a: { id: string }) => (store.t.delete(`tasks/${a.id}`), null) });
    const item = { app: "todo", collection: "tasks", row: { id: "a", title: "Plan" }, remove: "remove" };
    const bag = new Map<string, string>(), dt = { types: [] as string[], setData: (t: string, v: string) => (bag.set(t, v), dt.types.push(t)), getData: (t: string) => bag.get(t) ?? "", effectAllowed: "", dropEffect: "" };
    let got: unknown;
    const { container } = render(<div><div data-testid="src" {...(dragProps(item) as object)} /><div data-testid="dst" {...(dropProps((i) => (got = i)) as object)} /></div>);
    fireEvent.dragStart(container.querySelector("[data-testid=src]")!, { dataTransfer: dt });
    expect(bag.get("text/plain")).toBe("Plan");
    fireEvent.drop(container.querySelector("[data-testid=dst]")!, { dataTransfer: dt });
    expect(got).toEqual(item);
    const r = await moveRecord(got as typeof item, { app: "board", collection: "cards" }, { kind: "app", id: "board" });
    expect(r).toMatchObject({ ok: true });
    expect([...store.t.keys()].filter((k) => k.startsWith("tasks/"))).toEqual([]); // gone from the source
    expect([...store.t.values()].filter((d) => d.title === "Plan")).toHaveLength(1); // and in the target, once
    expect(store.t.has("cards/a")).toBe(false); // with a fresh id
  });
  it("a refused write removes nothing", async () => {
    const store = mem();
    useStorage(() => store, () => false);
    const r = await moveRecord({ app: "todo", collection: "tasks", row: { id: "a" }, remove: "remove" }, { app: "board", collection: "cards" }, { kind: "app", id: "calendar" });
    expect(r.ok).toBe(false);
    expect(await execute("data.query", { app: "board", collection: "cards" }, { kind: "app", id: "board" })).toMatchObject({ ok: true });
  });
});

describe("rich clipboard", () => {
  it("round-trips HTML with its text, an image, a file and an app item", () => {
    const html = "<p>Hello <b>bold</b></p>";
    expect(decode(encode({ html }))).toEqual({ text: "Hello bold", html });
    expect(decode(encode({ text: "x", image: "data:image/png;base64,AAA=", file: { name: "a.pdf", type: "application/pdf", uri: "file:///a.pdf" } }))).toMatchObject({ image: "data:image/png;base64,AAA=", file: { name: "a.pdf" } });
    const item = { app: "notes", collection: "pages", row: { id: "p0", title: "Welcome <&> \"x\"" } };
    expect(decode(encode({ item })).item).toEqual(item);
    const f = encode({ item }); delete f["application/x-utopia-item"]; // a browser that dropped the custom type: the record rides in the HTML
    expect(decode(f).item).toEqual(item);
  });
  it("copy then paste through the clipboard API gives the rich text back", async () => {
    let held: Record<string, string> = {};
    class CI { constructor(public d: Record<string, Blob>) {} get types() { return Object.keys(this.d); } getType = async (t: string) => this.d[t]; }
    vi.stubGlobal("ClipboardItem", CI);
    vi.stubGlobal("navigator", { clipboard: { write: async (items: CI[]) => { held = Object.fromEntries(await Promise.all(Object.entries(items[0].d).map(async ([k, b]) => [k, await b.text()]))); }, read: async () => [{ types: Object.keys(held), getType: async (t: string) => new Blob([held[t]]) }] } });
    await copy({ html: "<h1>Title</h1><p>body</p>" });
    expect(held["text/plain"]).toBe("Titlebody");
    expect(await paste()).toEqual({ text: "Titlebody", html: "<h1>Title</h1><p>body</p>" });
    vi.unstubAllGlobals();
  });
});

describe("Embed of another app", () => {
  it("draws one view of apps/notes in its own runtime, shows none of the host's data, and the host sees none of the embedded app's", async () => {
    const view = notes.messages[0].createSurface.components.find((c: { id: string }) => c.id === "rest") ? "rest" : "pinned";
    expect(viewOf(notes, view)).not.toBeNull();
    expect(viewOf(notes, "nope")).toBeNull();
    const host = app("calendar", undefined, [{ id: "root", component: "Column", children: ["me", "e"] }, { id: "me", component: "Text", text: { "@path": "/secret" } }, { id: "e", component: "Embed", app: "notes", view }], { secret: "host-secret" });
    expect(host.utopia.id).toBe("calendar");
    const rt = new AppRuntime(host, undefined, { save: () => undefined, native: async () => undefined });
    render(<AppView runtime={rt} />);
    expect(screen.getByText("host-secret")).toBeTruthy();
    expect(screen.getByText(/A blank page/)).toBeTruthy(); // notes' own screen, from its own runtime
    expect(JSON.stringify(rt.data)).not.toContain("blank"); // the host's data model never took it in
    expect(screen.getAllByRole("group", { name: "Notes" })).toHaveLength(1);
  });
  it("an app can't embed itself, and a missing app shows an install hint", async () => {
    const host = app("notes", undefined, [{ id: "root", component: "Column", children: ["e"] }, { id: "e", component: "Embed", app: "notes" }]);
    render(<AppView runtime={new AppRuntime(host, undefined, { save: () => undefined, native: async () => undefined })} />);
    expect(screen.getByText("An app can't embed itself")).toBeTruthy();
    cleanup();
    const h2 = app("calendar", undefined, [{ id: "root", component: "Column", children: ["e"] }, { id: "e", component: "Embed", app: "ghost" }]);
    render(<AppView runtime={new AppRuntime(h2, undefined, { save: () => undefined, native: async () => undefined })} />);
    expect(screen.getByText("Install ghost to see this")).toBeTruthy();
  });
});
