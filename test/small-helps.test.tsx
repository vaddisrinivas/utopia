// @vitest-environment jsdom
// Small helps in the shared controls: an × in a search box, the phone keyboard's own Search and Done, Copy in a row's menu, a table that stays sorted, and the way back to today in the month.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppView } from "@utopia/core/AppView";
import { CATALOG_ID } from "@utopia/runtime/package";
import { checkV1 as check, parseV1 as parsePackage } from "./support/v1";
import { AppRuntime } from "@utopia/runtime/runtime";
import { current, toast } from "@utopia/util/toast";

const win = vi.hoisted(() => ({ width: 1200 }));
const copied = vi.hoisted(() => ({ text: "", ok: true, raw: false }));
const month = vi.hoisted(() => ({ made: [] as (string | undefined)[], turn: (_: { dateString: string }): void => undefined }));
vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), useWindowDimensions: () => ({ width: win.width, height: 800, scale: 1, fontScale: 1 }) }));
vi.mock("expo-clipboard", () => ({ setStringAsync: (t: string) => { if (copied.raw) throw new Error("NotAllowedError: the request is not allowed"); copied.text = t; return Promise.resolve(copied.ok); } }));
vi.mock("react-native-calendars", async (stub) => { const { useState } = await import("react"); return { ...(await stub<object>()), Calendar: (p: { current?: string; onMonthChange?: (m: { dateString: string }) => void }) => { useState(() => month.made.push(p.current)); month.turn = p.onMonthChange ?? month.turn; return null; } }; });
afterEach(() => { cleanup(); win.width = 1200; });

const P = (path: string) => ({ "@path": path });
const show = (components: Record<string, unknown>[], data: Record<string, unknown> = {}, id = "t") => {
  const pkg = parsePackage({
    name: id, description: "t", utopia: { v: 1, id, actions: { typed: [{ set: "/ui/ran", to: P("/$event/value") }], open: [{ set: "/ui/ran", to: "open" }] } },
    messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { ui: { q: "", ran: "", day: "" }, ...data }, components: [{ id: "root", component: "Column", children: components.map((c) => String(c.id)).filter((c) => c !== "card") }, ...components] } }],
  });
  expect(check(pkg)).toEqual([]);
  const rt = new AppRuntime(pkg, undefined, { save: () => undefined, native: async () => undefined }), failed = vi.fn(rt.partFailed);
  Object.assign(rt, { partFailed: failed }); // told of each part that could not be drawn
  return { rt, failed, view: render(<AppView runtime={rt} />) };
};

describe("a search box", () => {
  const box = (o = {}) => ({ id: "f", component: "TextField", label: "Search tasks", value: P("/ui/q"), action: { event: { name: "typed" } }, ...o });
  it("has an × while it holds text: that empties it, runs its search again and leaves you in it", async () => {
    const { rt } = show([box()]), field = screen.getByLabelText("Search tasks");
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
    fireEvent.change(field, { target: { value: "milk" } });
    await act(async () => undefined);
    expect(rt.read("/ui/ran")).toBe("milk");
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    await act(async () => undefined);
    expect([rt.read("/ui/q"), rt.read("/ui/ran"), document.activeElement]).toEqual(["", "", field]);
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
  });
  it("is the only field with one", () => {
    show([box({ label: "Name", value: P("/name") })], { name: "Ann" });
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
  });
  it("a search box is known by its word in the person's language, wherever it stands in the line", async () => {
    const { setLang } = await import("../src/shell/strings"), { w } = await import("../src/shell/strings/localize"), { loadWords } = await import("../src/shell/strings/tables"), { hook } = await import("@utopia/util/say"), was = hook.w;
    try {
      for (const lang of ["hi", "ja", "de"] as const) {
        await loadWords(lang); setLang(lang); hook.w = w;
        const label = w(lang === "de" ? "Find readings" : lang === "hi" ? "Search help" : "Search your apps"), name = w("Name");
        show([box({ label }), box({ id: "n", label: name })]);
        expect([label, name].map((l) => screen.getByLabelText(l).getAttribute("enterkeyhint")), lang).toEqual(["search", null]);
        cleanup();
      }
    } finally { setLang(null); hook.w = was; }
    show([box({ label: "Name of the search" })]);
    expect(screen.getByLabelText("Name of the search").getAttribute("enterkeyhint")).toBeNull();
  });
  it("names the phone keyboard's key: Search in a search box, Done where Enter does something, else the phone's own", () => {
    show([box(), box({ id: "g", label: "Add", onSubmit: { event: { name: "open" } } }), box({ id: "h", label: "Name" })]);
    expect(["Search tasks", "Add", "Name"].map((l) => screen.getByLabelText(l).getAttribute("enterkeyhint"))).toEqual(["search", "done", null]);
  });
});

describe("a list", () => {
  const rows = [{ id: "a", name: "Bea", phone: "555 0101", note: "Dentist" }, { id: "b", name: "Al", phone: "", note: "", locked: true }];
  const list = { id: "l", component: "List", children: { path: "/rows" }, item: { title: "name", sub: "note", meta: [{ field: "phone", label: "Phone" }] }, primary: { label: "Open", action: { event: { name: "open" } } }, actions: [{ label: "Archive", action: { event: { name: "open" } } }] };
  it("copies what a row shows from its menu, not a locked one, and says when the copy failed", async () => {
    show([list], { rows });
    fireEvent.click(screen.getByRole("button", { name: "More for Bea" }));
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Copy" })));
    await vi.waitFor(() => expect(current()?.msg).toBe("Copied"));
    expect(copied.text).toBe("Bea\nDentist\n555 0101");
    copied.ok = false;
    fireEvent.click(screen.getByRole("button", { name: "More for Bea" }));
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Copy" })));
    await vi.waitFor(() => expect(current()?.msg).toBe("Couldn't copy that"));
    fireEvent.click(screen.getByRole("button", { name: "More for Al" }));
    expect(screen.queryByRole("button", { name: "Copy" })).toBeNull();
  });
  it("says it couldn't copy in plain words, whatever the browser threw", async () => {
    copied.raw = true; toast(""); show([list], { rows });
    fireEvent.click(screen.getByRole("button", { name: "More for Bea" }));
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Copy" })));
    await vi.waitFor(() => expect(current()?.msg).toBeTruthy());
    copied.raw = false;
    expect(current()?.msg).toBe("Couldn't copy that");
  });
  it("survives a sync that takes the last row away under its open menu: nothing left to copy", async () => {
    const { rt, failed } = show([list], { rows: [rows[0], { id: "z", name: "Zoe" }] });
    fireEvent.click(screen.getByRole("button", { name: "More for Zoe" }));
    expect(screen.getByRole("button", { name: "Copy" })).toBeTruthy();
    await act(async () => rt.write("/rows", [rows[0]]));
    expect(failed).not.toHaveBeenCalled(); // else the list says "This widget can't be shown" until the next change
    expect(screen.getByRole("button", { name: "More for Bea" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Copy" })).toBeNull();
  });
  it("stays sorted as you left it when you come back, each app its own", () => {
    const heads = () => screen.getAllByRole("columnheader").find((h) => h.textContent?.startsWith("Name"))!;
    show([list], { rows }, "one"); fireEvent.click(heads()); fireEvent.click(heads());
    expect(heads().getAttribute("aria-sort")).toBe("descending");
    cleanup(); show([list], { rows }, "one"); expect(heads().getAttribute("aria-sort")).toBe("descending");
    cleanup(); show([list], { rows }, "two"); expect(heads().getAttribute("aria-sort")).toBe("none");
  });
  it("keeps that order to the view you sorted: not in cards of the same list, nor in a narrow window, where no heading could undo it", () => {
    const both = [list, { id: "m", component: "List", children: { path: "/rows" }, item: { view: "card" } }, { id: "card", component: "Text", text: P("tag") }], data = { rows: [{ id: "a", name: "Bea", tag: "tag B" }, { id: "b", name: "Al", tag: "tag A" }] };
    const cards = () => screen.getAllByText(/^tag /).map((e) => e.textContent), head = () => screen.getByRole("columnheader", { name: /^Name/ });
    show(both, data, "views"); fireEvent.click(head());
    cleanup(); show(both, data, "views");
    expect([head().getAttribute("aria-sort"), cards()]).toEqual(["ascending", ["tag B", "tag A"]]);
    cleanup(); win.width = 400; show([list], data, "views");
    expect(screen.getAllByRole("button", { name: /^(Bea|Al)$/ }).map((b) => b.getAttribute("aria-label"))).toEqual(["Bea", "Al"]);
  });
});

it("a month other than this one has a Today button that brings this month back and picks nothing", async () => {
  const { rt } = show([{ id: "c", component: "Calendar", data: P("/rows"), value: P("/ui/day") }], { rows: [] });
  await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
  expect(screen.queryByRole("button", { name: "Today" })).toBeNull();
  await act(async () => month.turn({ dateString: "2031-05-01" }));
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Today" })));
  expect(month.made).toHaveLength(2);
  expect(screen.queryByRole("button", { name: "Today" })).toBeNull();
  expect(rt.read("/ui/day")).toBe("");
});
