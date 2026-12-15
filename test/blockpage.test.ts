// Home's page of blocks (ADR 0060): grid placement per class, editing and Undo, templates without loss.
import { describe, expect, it } from "vitest";
import * as P from "../packages/blocks/page";

let n = 0;
const newId = () => `n${++n}`;
const w = (id: string, size: P.Size, app = id, widget = "glance"): P.Block => ({ id, type: "widget", app, widget, size });
const sample: P.Page = [w("a", "xl"), w("b", "s"), w("c", "s"), w("d", "m"), { id: "h", type: "heading", text: "Hi" }, w("e", "l")];

describe("grid", () => {
  it("is 4, 8 or 12 columns by window width", () => { expect([599, 600, 1023, 1024, 1920].map((x) => P.colsFor(x))).toEqual([4, 8, 8, 12, 12]); });
  it("packs widgets densely with no overlap and fills the width; other blocks are full-width runs", () => {
    for (const cols of [4, 8, 12]) {
      const runs = P.layout(sample, cols);
      expect(runs.map((r) => r.kind)).toEqual(["grid", "block", "grid"]);
      for (const r of runs) if (r.kind === "grid") {
        const cells = new Set<string>();
        for (const i of r.items) for (let y = i.y; y < i.y + i.h; y++) for (let x = i.x; x < i.x + i.w; x++) { expect(x).toBeLessThan(cols); expect(cells.has(`${x},${y}`)).toBe(false); cells.add(`${x},${y}`); }
      }
      const first = runs[0] as Extract<P.Run, { kind: "grid" }>;
      expect(first.items[0]).toMatchObject({ x: 0, y: 0, w: Math.min(cols, 4 * P.unitOf(cols)), h: P.unitOf(cols) * 2 }); // xl is 4 cells wide, 2 high, at every class
    }
  });
  it("fills holes a later small widget fits", () => {
    const runs = P.layout([w("a", "l"), w("b", "xl"), w("c", "s")], 4);
    const g = runs[0] as Extract<P.Run, { kind: "grid" }>;
    expect(g.items.find((i) => i.id === "c")).toMatchObject({ x: 2, y: 0 }); // beside the l, above the xl
  });
});

describe("editing", () => {
  it("moves, resizes within what the widget offers, removes, and every step undoes and redoes", () => {
    let page = sample, h = P.fresh();
    const step = (next: P.Page) => { h = P.did(h, page); page = next; };
    step(P.move(page, "e", 0)); expect(page[0].id).toBe("e");
    step(P.resize(page, "b", 1, ["s", "m"])); expect((page.find((b) => b.id === "b") as { size: string }).size).toBe("m");
    step(P.resize(page, "b", 1, ["s", "m"])); expect((page.find((b) => b.id === "b") as { size: string }).size).toBe("m"); // no bigger size offered
    step(P.remove(page, "c")); expect(page.some((b) => b.id === "c")).toBe(false);
    const u = P.undo(h, page)!; expect(u.page.some((b) => b.id === "c")).toBe(true);
    const r = P.redo(u.hist, u.page)!; expect(r.page.some((b) => b.id === "c")).toBe(false);
    let back = page; for (let u2 = P.undo(h, back); u2; u2 = P.undo(u2.hist, back)) { back = u2.page; h = u2.hist; }
    expect(back).toEqual(sample);
  });
  it("a drop lands before or after the nearest block", () => {
    const centres = [{ x: 10, y: 10 }, { x: 30, y: 10 }, { x: 10, y: 30 }];
    expect(P.slotAt(centres, 28, 10)).toBe(1);
    expect(P.slotAt(centres, 10, 90)).toBe(3);
  });
});

describe("templates", () => {
  const tpl: P.Template = { id: "focus", name: "Focus", blocks: [{ type: "heading", text: "Focus" }, w("x", "m", "tasks"), w("y", "m", "ghost")] as never };
  const mine: P.Page = [{ id: "note", type: "text", text: "my own" }, w("p", "s", "tasks")];
  it("adds to the page and keeps every block the person has; skips apps that are not installed and widgets already there", () => {
    const r = P.apply(mine, tpl, { installed: (a) => a !== "ghost", newId });
    expect(r.page.slice(0, 2)).toEqual(mine);
    expect(r.page.filter((b) => b.type === "widget")).toHaveLength(1); // tasks/glance already there; ghost skipped
    expect(r.page.some((b) => b.type === "heading")).toBe(true);
  });
  it("replace returns the page it replaced, so nothing is lost", () => {
    const r = P.apply(mine, tpl, { replace: true, installed: () => true, newId });
    expect(r.replaced).toEqual(mine);
    expect(r.page.some((b) => b.id === "note")).toBe(false);
  });
  it("merges two devices' pages without dropping a block, and cleans junk", () => {
    expect(P.merge(mine, [{ id: "note", type: "text", text: "other" }, { id: "z", type: "divider" }]).map((b) => b.id)).toEqual(["note", "p", "z"]);
    expect(P.clean([{ id: "a", type: "divider" }, { id: "a", type: "divider" }, { type: "x" }, { id: "w", type: "widget", app: "t" }])).toHaveLength(1);
  });
});

describe("catalog", () => {
  it("every catalog widget and template is valid", async () => {
    const store = new Map<string, string>();
    globalThis.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } as never;
    const { vi } = await import("vitest");
    vi.doMock("../packages/device/device", () => ({ library: { all: () => [], get: () => undefined, pinned: () => [], syncSoon: () => undefined, data: () => undefined } }));
    vi.doMock("../packages/device/home", () => ({ widget: () => null, onHome: () => () => undefined }));
    const M = await import("../packages/device/page"), W = await import("../packages/device/widgets");
    expect(M.widgetCatalog).toHaveLength(10);
    for (const c of M.widgetCatalog) expect(M.verifyCatalog(c), c.widget.id).toMatchObject({ ok: true });
    const c = M.widgetCatalog[0];
    expect(() => M.installCatalog(c, [])).toThrow(/allow/); // nothing read without a yes
    expect(M.installCatalog(c, c.needs).id).toBe(c.widget.id);
    expect(W.custom.list().map((w) => w.id)).toEqual([c.widget.id]);
    expect(M.templates.map((t) => t.id)).toEqual(["focus", "family", "fitness", "minimal", "classic"]);
    M.page.set([{ id: "a", type: "divider" }]);
    M.page.set([{ id: "b", type: "divider" }]);
    expect(M.page.history()[0].page).toEqual([{ id: "a", type: "divider" }]);
  });
});
