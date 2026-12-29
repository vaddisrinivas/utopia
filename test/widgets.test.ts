// Widgets (ADR 0060): defaults, the one checker, grants (no grant, no data), the builder, custom documents and the assistant's output.
import { beforeEach, describe, expect, it, vi } from "vitest";

const mem = vi.hoisted(() => ({ data: {} as Record<string, Record<string, unknown>>, apps: {} as Record<string, unknown> }));
vi.mock("@utopia/device/device", () => ({ library: { get: (id: string) => mem.apps[id], all: () => Object.values(mem.apps), data: (id: string) => mem.data[id] } }));
vi.mock("@utopia/device/home", () => ({ widget: (p: { name: string }) => (p.name === "Water" ? { stats: [{ label: "glasses", value: "3" }] } : null) }));
const store = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
const W = await import("@utopia/device/widgets");

const app = (id: string, name: string, extra: object = {}) => ({ name, description: "", messages: [], utopia: { id, ...extra } }) as never;
beforeEach(() => { store.clear(); mem.apps = { money: app("money", "Money"), water: app("water", "Water") }; mem.data = { money: { balance: 120, bills: [{ id: 1, title: "Rent" }] } }; });

describe("widgets", () => {
  it("gives every app a default widget from its glance, else its name", () => {
    expect(W.widgetsOf(mem.apps.water as never)[0].components.some((c) => c.component === "Stat")).toBe(true);
    const d = W.widgetsOf(mem.apps.money as never);
    expect(d).toHaveLength(1);
    expect(W.checkWidget(d[0]).ok).toBe(true);
  });
  it("refuses code, unknown parts and bad shapes in plain words", () => {
    const ok = W.build({ title: "Cash", sources: [{ app: "money", paths: ["/balance"] }], layout: "stat" });
    expect(W.checkWidget(ok, { granted: () => true }).ok).toBe(true);
    expect(W.checkWidget("{nope", {})).toEqual({ ok: false, text: expect.stringContaining("valid JSON") });
    expect(W.checkWidget({ ...ok, components: [...ok.components, { id: "x", component: "Embed", url: "x" }] }, { granted: () => true })).toMatchObject({ ok: false, text: expect.stringContaining("Embed") });
    expect(W.checkWidget({ ...ok, components: [{ id: "root", component: "Text", text: "<script>1</script>" }] }, { granted: () => true })).toMatchObject({ ok: false });
    expect(W.checkWidget({ ...ok, sizes: ["huge"] }, { granted: () => true })).toMatchObject({ ok: false });
  });
  it("reads nothing from another app until it is granted, and nothing after it is revoked", () => {
    const w = W.build({ title: "Cash", sources: [{ app: "money", paths: ["/balance"] }], layout: "stat" });
    expect(W.checkWidget(w)).toMatchObject({ ok: false, text: expect.stringContaining("allow") });
    expect(W.dataFor(w, undefined)).toEqual({});
    W.grants.set(w.id, "money", true);
    expect(W.dataFor(w, undefined)).toEqual({ money: { balance: 120 } });
    expect(W.grants.says(w, () => "Money")).toEqual(["Reads Money: /balance"]);
    W.grants.set(w.id, "money", false);
    expect(W.dataFor(w, undefined)).toEqual({});
  });
  it("an app's own widget reads its own data with no grant", () => {
    expect(W.dataFor({ id: "a", title: "a", sizes: ["s"], components: [] }, mem.apps.money as never)).toMatchObject({ balance: 120 });
  });
  it("the builder makes a valid widget for every layout", () => {
    W.grants.set("m", "money", true);
    for (const layout of W.LAYOUTS) {
      const w = W.build({ title: "M", id: "m", sources: [{ app: "money", paths: ["/balance", "/bills"] }], layout });
      expect(W.checkWidget(w, { granted: (a) => W.grants.has("m", a) }), layout).toEqual({ ok: true, widget: w });
    }
  });
  it("a new widget never takes the place of another: same title, a title without Latin letters, or a shared one with the same id", () => {
    const make = (title: string) => W.build({ title, sources: [], layout: "stat" });
    const a = W.custom.save(make("Cash")), b = W.custom.save(make("Cash")), c = W.custom.save(make("पैसा")), d = W.custom.save(make("पानी"));
    const e = W.shareIn(W.shareOut(a));
    if (e.ok) W.custom.save(e.widget);
    expect(new Set(W.custom.list().map((x) => x.id)).size).toBe(5);
    expect([a, b, c, d].map((x) => W.custom.history(x.id))).toEqual([[], [], [], []]);
    W.custom.remove(a.id);
    expect(make("Cash").id).not.toBe(a.id); // it would inherit what the removed one may read
  });
  it("custom widgets are documents: a new save keeps the old copy, removal can be undone", () => {
    const w = W.build({ title: "Own", sources: [], layout: "stat" });
    W.custom.save(w);
    W.custom.save({ ...w, title: "Own 2" });
    expect(W.custom.list()).toMatchObject([{ title: "Own 2", rev: 2 }]);
    expect(W.custom.history("own")).toMatchObject([{ title: "Own", rev: 1 }]);
    W.custom.remove("own");
    expect(W.custom.list()).toEqual([]);
    expect(W.custom.history("own")).toHaveLength(2);
    expect(() => W.custom.save({ id: "x" })).toThrow(/title/);
  });
  it("only shareable widgets show inside another app; Home shows any", () => {
    const w = { id: "a", title: "a", sizes: ["s"], components: [] } as never;
    expect(W.mayShow(w, "sys-start")).toBe(true);
    expect(W.mayShow(w, "calendar")).toBe(false);
    expect(W.mayShow({ ...(w as object), shareable: true } as never, "calendar")).toBe(true);
  });
});

it("a damaged or empty record of what widgets may read counts as no permission, and doesn't stop Home", () => {
  for (const kept of ["null", "{", ""]) {
    localStorage.setItem("utopia:widget-grants", kept);
    expect([kept, W.grants.has("w", "habits")]).toEqual([kept, false]);
  }
  localStorage.removeItem("utopia:widget-grants");
});
