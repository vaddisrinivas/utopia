import { describe, expect, it } from "vitest";
import { followScreens, keepDepth } from "../packages/device/webBack";
import type { JsonObject } from "@utopia/a2ui";

/** A browser's history: entries with a state each; go() answers later, with a popstate. */
function browser() {
  const entries: unknown[] = [{ id: "home" }, { id: "app" }], pops = new Set<() => void>();
  let at = 1;
  const history = {
    get state() { return entries[at] as { screen?: number } | null; },
    pushState(s: unknown) { entries.splice(++at, entries.length, s); },
    go(n: number) { queueMicrotask(() => { at += n; pops.forEach((f) => f()); }); },
  };
  return { history, addEventListener: (_: "popstate", f: () => void) => void pops.add(f), removeEventListener: (_: "popstate", f: () => void) => void pops.delete(f), at: () => at };
}
const tick = () => new Promise((r) => setTimeout(r));
function setup(stack = ["list"]) {
  const win = browser(), subs = new Set<() => void>();
  const rt = {
    stack, data: {} as JsonObject,
    processor: { subscribe: (f: () => void) => (subs.add(f), () => void subs.delete(f)) },
    run: async (ops: { go?: string; back?: boolean }[]) => { for (const o of ops) rt.stack = o.go ? [...rt.stack, o.go] : rt.stack.slice(0, -1); subs.forEach((f) => f()); },
  };
  const f = followScreens(win, rt, () => true);
  return { win, rt, f, show: (s: string) => rt.run([{ go: s }]), press: async (n: number) => { win.history.go(n); await tick(); } };
}

describe("the browser's Back and Forward follow an app's own screens", () => {
  it("Back goes one screen back, Forward one on, and only then leaves", async () => {
    const t = setup();
    await t.show("note");
    await t.show("cover");
    await t.press(-1);
    expect(t.rt.stack).toEqual(["list", "note"]);
    await t.press(1);
    expect(t.rt.stack).toEqual(["list", "note", "cover"]);
    await t.press(-2);
    expect(t.rt.stack).toEqual(["list"]);
    expect(t.win.at()).toBe(1); // still the app's own entry: the next Back leaves
  });
  it("Forward does not go back into a note that is locked", async () => {
    const t = setup();
    await t.show("note");
    t.rt.data = { ui: { open: "n1" }, notes: [{ id: "n1", locked: true }] };
    await t.press(-1);
    await t.press(1);
    await tick();
    expect(t.rt.stack).toEqual(["list"]);
    expect(t.win.at()).toBe(1);
  });
  it("the app's own back takes its history entry with it", async () => {
    const t = setup();
    await t.show("note");
    await t.rt.run([{ back: true }]);
    await tick();
    expect(t.win.at()).toBe(1);
  });
  it("screens kept from last time each get an entry", async () => {
    const t = setup(["list", "note"]);
    await t.press(-1);
    expect(t.rt.stack).toEqual(["list"]);
  });
  it("the router rewriting the entry keeps the depth; another place does not get it", () => {
    let state: unknown = { id: "a", screen: 1 };
    const win = { location: { href: "http://x/app/notes", pathname: "/app/notes" }, history: { get state() { return state; }, replaceState: (s: unknown, _unused: string, _url?: string | URL | null) => void (state = s) } };
    keepDepth(win);
    win.history.replaceState({ id: "b" }, "", "/app/notes");
    expect(state).toEqual({ id: "b", screen: 1 });
    win.history.replaceState({ id: "c" }, "", "/");
    expect(state).toEqual({ id: "c" });
  });
  it("closing the app drops its entries first", async () => {
    const t = setup();
    await t.show("note");
    let left = false;
    expect(t.f.leave(() => (left = true))).toBe(true);
    await tick();
    expect([left, t.win.at(), t.rt.stack.length]).toEqual([true, 1, 2]);
    expect(t.f.leave(() => undefined)).toBe(false); // nothing of its own left: close as usual
  });
});
