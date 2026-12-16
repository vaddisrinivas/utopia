import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import vm from "node:vm";
import { beforeAll, describe, expect, it } from "vitest";
import { parsePackage } from "../packages/runtime/package";
import { appLetters } from "../packages/runtime/watchSync";

/** ADR 0074: the watch runs an app on its own. The bundle that quickjs-ng runs on the watch is loaded here in a bare context holding only the host the watch gives it. */
const out = join(mkdtempSync(join(tmpdir(), "watch-")), "runtime.js");
const pkg = (id: string) => JSON.stringify(parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8"))));
type Tree = { t: string; kids?: Tree[]; rows?: { node: Tree; acts: { label: string; ev: number }[] }[]; label?: string; ev?: number; text?: string };
const find = (n: Tree, f: (n: Tree) => boolean): Tree[] => [...(f(n) ? [n] : []), ...(n.kids ?? []).flatMap((k) => find(k, f)), ...(n.rows ?? []).flatMap((r) => find(r.node, f))];

function boot(store: Record<string, string> = {}) {
  const ctx = vm.createContext({ host: { get: (k: string) => store[k] ?? null, set: (k: string, v: string) => void (store[k] = v), now: () => Date.now(), random: Math.random, fetch: () => undefined }, console });
  vm.runInContext(readFileSync(out, "utf8"), ctx);
  return { w: (ctx as { utopiaWatch: Record<string, (...a: unknown[]) => unknown> }).utopiaWatch, store };
}
const screen = (w: ReturnType<typeof boot>["w"]) => JSON.parse(w.screen() as string) as { tree: Tree; canBack: boolean };

describe("the watch runtime bundle", () => {
  beforeAll(() => void execFileSync("node", ["scripts/watch-bundle.mjs", out]), 60_000);

  it("stays small enough for a wrist", () => expect(statSync(out).size).toBeLessThan(900 * 1024));

  it("opens an app on its own data and draws a list of boxes", () => {
    const { w } = boot();
    w.open(pkg("habits"));
    const t = screen(w).tree;
    expect(find(t, (n) => n.t === "list").length).toBe(1);
    expect(find(t, (n) => n.label === "⬜️").length).toBeGreaterThan(0);
  });

  it("checks an item off and keeps it across a restart, with no phone", async () => {
    const first = boot();
    first.w.open(pkg("habits"));
    const box = find(screen(first.w).tree, (n) => n.label === "⬜️")[0];
    expect(await first.w.act(box.ev)).toBe("ok");
    const again = boot(first.store); // a new runtime on the same store: a restart
    again.w.open(pkg("habits"));
    expect(find(screen(again.w).tree, (n) => n.label === "⬜️").length).toBe(find(screen(first.w).tree, (n) => n.label === "⬜️").length);
    expect(find(screen(again.w).tree, (n) => n.label === "✅").length).toBe(2);
  });

  it("joins another device's rows and never drops this one's", () => {
    const { w, store } = boot();
    w.open(pkg("habits"));
    const mine = JSON.parse(store["data:habits"] ?? w.data() as string);
    const theirs = { habits: [...mine.habits, { id: "z9", name: "Stretch", done: false, streak: 0 }] };
    expect(w.merge(JSON.stringify(theirs))).toBe("1");
    expect(JSON.parse(w.data() as string).habits.map((h: { id: string }) => h.id)).toEqual(expect.arrayContaining(["h1", "h2", "z9"]));
    expect(w.merge(JSON.stringify(theirs))).toBe("0"); // the same again: nothing to do
  });

  it("joins edits to different fields of one row, and keeps both values of a field both changed", async () => {
    type H = { id: string; name: string; streak: number; done: boolean };
    const { w } = boot();
    w.open(pkg("habits"));
    const was = JSON.parse(w.data() as string).habits as H[];
    w.merge(JSON.stringify({ habits: was })); // a first exchange: this is what both agree on
    await w.act(find(screen(w).tree, (n) => n.label === "⬜️")[0].ev); // this watch ticks one box
    const mine = (JSON.parse(w.data() as string).habits as H[]).find((h, i) => h.done !== was[i].done)!;
    const theirs = was.map((h) => (h.id === mine.id ? { ...h, name: "Drink more water" } : h)); // the phone renamed that row
    expect(w.merge(JSON.stringify({ habits: theirs }))).toBe("1");
    const row = () => (JSON.parse(w.data() as string).habits as H[]).find((h) => h.id === mine.id)!;
    expect(row()).toMatchObject({ name: "Drink more water", done: mine.done, streak: mine.streak }); // two edits, two devices, one row, nothing lost
    expect(JSON.parse(w.data() as string).$conflicts ?? []).toEqual([]);
    // both changed the same field (the tick raised the streak here, the phone set it too): the phone's value stands, this watch's own is kept beside it
    expect(w.merge(JSON.stringify({ habits: theirs.map((h) => (h.id === mine.id ? { ...h, streak: 99 } : h)) }))).toBe("2");
    expect(row().streak).toBe(99);
    expect(JSON.parse(w.data() as string).$conflicts).toEqual([{ path: ["habits", mine.id, "streak"], mine: mine.streak, theirs: 99 }]);
  });

  it("queues changes made before pairing and sends each once", async () => {
    const { w } = boot();
    w.open(pkg("habits"));
    const box = find(screen(w).tree, (n) => n.label === "⬜️")[0];
    await w.act(box.ev);
    const [[app, n]] = JSON.parse(w.pending() as string) as [string, number][];
    expect(app).toBe("habits");
    expect(JSON.parse(JSON.parse(w.syncOut("habits", n) as string).letters[0])).toMatchObject({ t: "sync", app: "habits" });
    expect(w.status("habits")).toBe("Not synced yet"); // never silent
    await w.act(find(screen(w).tree, (x) => x.label === "✅")[0].ev); // another change while that one was in flight
    w.sent(app, n);
    expect(JSON.parse(w.pending() as string)).toHaveLength(1); // the newer change stays queued
    const [[, m]] = JSON.parse(w.pending() as string) as [string, number][];
    w.sent(app, m);
    expect(JSON.parse(w.pending() as string)).toEqual([]);
  });

  it("holds the phone's data for an app that is not open and joins it when it is", () => {
    const { w, store } = boot();
    w.open(pkg("habits"));
    const was = JSON.parse(w.data() as string).habits;
    w.hold("habits", JSON.stringify({ habits: was.map((h: { id: string }) => (h.id === "h1" ? { ...h, name: "Drink more water" } : h)) }));
    const again = boot(store);
    again.w.open(pkg("habits")); // opened later: what was held is joined in
    expect(JSON.parse(again.w.data() as string).habits.find((h: { id: string }) => h.id === "h1").name).toBe("Drink more water");
  });

  it("keeps a copy when the phone empties a table, and undo puts it back", () => {
    const { w } = boot();
    w.open(pkg("habits"));
    const was = JSON.parse(w.data() as string).habits;
    w.merge(JSON.stringify({ habits: was })); // agreed
    w.merge(JSON.stringify({ habits: [] })); // the phone deleted every habit
    expect(JSON.parse(w.data() as string).habits).toEqual([]);
    expect(w.undo()).toBe("1");
    expect(JSON.parse(w.data() as string).habits).toEqual(was);
  });

  it("puts an app sent in parts back together", () => {
    const { w, store } = boot();
    const file = pkg("habits");
    for (const l of appLetters("habits", file)!.reverse()) w.receive(l); // out of order
    expect(store["pkg:habits"]).toBe(file);
  });

  it("shows a plain row for a component the wrist lacks, never nothing", () => {
    const { w } = boot();
    const app = JSON.parse(pkg("habits"));
    app.messages[0].createSurface.components.push({ id: "odd", component: "Heatmap", label: "Year" });
    app.messages[0].createSurface.components.find((c: { id: string }) => c.id === "root").children.push("odd");
    w.open(JSON.stringify(app));
    expect(find(screen(w).tree, (n) => n.t === "fallback" && n.text === "Year").length).toBe(1);
  });
});
