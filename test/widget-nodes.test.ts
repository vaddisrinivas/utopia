// A widget drawn by the OS and the watch (ADR 0060): its nodes come from the widget's own JSON and only the data it may read.
import { describe, expect, it, vi } from "vitest";
const mem = vi.hoisted(() => ({ data: { money: { balance: 120, bills: [{ title: "Rent" }, { title: "Phone" }], rides: [{ km: 3 }, { km: 5 }] }, water: {} } as Record<string, Record<string, unknown>> }));
vi.mock("@utopia/device/device", () => ({ library: { get: (id: string) => (mem.data[id] ? { name: id, description: "", messages: [], utopia: { id } } : undefined), all: () => [], data: (id: string) => mem.data[id], pinned: () => [], syncSoon: () => undefined } }));
vi.mock("@utopia/device/home", () => ({ widget: () => null, onHome: () => () => undefined }));
const store = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
const N = await import("@utopia/device/widgetNodes"), W = await import("@utopia/device/widgets"), P = await import("@utopia/device/page");

describe("widget nodes", () => {
  it("draws stat, list, chart and ring from the data the widget may read; nothing before the grant", () => {
    const w = { ...W.build({ title: "Money", id: "m", sources: [{ app: "money", paths: ["/balance", "/bills"] }], layout: "mixed" }) };
    expect(N.nodesOf(w, W.dataFor(w, undefined, "m")).find((n) => n.t === "stat")).toMatchObject({ value: "–" }); // not granted: no data
    W.grants.set("m", "money", true);
    const nodes = N.nodesOf(w, W.dataFor(w, undefined, "m"));
    expect(nodes.find((n) => n.t === "stat")).toMatchObject({ value: "120" });
    const l = W.build({ title: "Bills", id: "b", sources: [{ app: "money", paths: ["/bills"] }], layout: "list" });
    W.grants.set("b", "money", true);
    expect(N.nodesOf(l, W.dataFor(l, undefined, "b")).find((n) => n.t === "list")).toEqual({ t: "list", items: ["Rent", "Phone"] });
    const c = { id: "c", title: "c", sizes: ["m"], components: [{ id: "root", component: "Plot", data: { "@path": "/money/rides" }, valueKey: "km" }, ] } as never;
    W.grants.set("c", "money", true);
    expect(N.nodesOf({ ...(c as object), sources: [{ app: "money", paths: ["/rides"] }] } as never, W.dataFor({ sources: [{ app: "money", paths: ["/rides"] }] } as never, undefined, "c"))).toEqual([{ t: "chart", label: "–", points: [3, 5] }]);
  });
  it("the snapshot has the page's widgets, the custom ones included", () => {
    W.custom.save(W.build({ title: "Own", id: "own", sources: [], layout: "stat" }));
    P.page.set([{ id: "x", type: "widget", app: "yours", widget: "own", size: "m" }, { id: "h", type: "divider" }]);
    const s = N.widgetsSnapshot();
    expect(s.widgets.map((w) => [w.key, w.title])).toEqual([["x", "Own"]]);
  });
});

describe("the phone snapshot carries WID1 fields", () => {
  it("a widget with a button and a look has them in its placed form; one without has none", () => {
    const w = { ...W.build({ title: "Cups", id: "cups", sources: [], layout: "stat" }), buttons: [{ label: "+1", app: "water", action: "add" }], look: { tint: "wallpaper" as const }, ai: { perDay: 3 } };
    W.custom.save(w);
    P.page.set([{ id: "y", type: "widget", app: "yours", widget: "cups", size: "m" }]);
    expect(N.widgetsSnapshot().widgets[0]).toMatchObject({ look: { tint: "wallpaper" }, aiLeft: 3, buttons: [] }); // +1 is not in Quick actions yet, so no key to tap
    expect(N.widgetsSnapshot(8, (l) => (l === "+1" ? "k1" : undefined)).widgets[0].buttons).toEqual([{ label: "+1", k: "k1" }]);
    delete mem.data.water; // the app is gone: the person's own words about it stay in Utopia, the button has its action's name (ADR 0188)
    expect(N.widgetsSnapshot(8, (l) => (l === "+1" ? "k1" : undefined)).widgets[0].buttons).toEqual([{ label: "add", k: "k1" }]);
  });
});
