// @no-shell
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import vm from "node:vm";
import { beforeAll, describe, expect, it } from "vitest";
import { initialData, parsePackage } from "@utopia/runtime/package";
import { appLetters } from "@utopia/runtime/watchSync";

/** ADR 0074: the watch runs an app on its own. The bundle that quickjs-ng runs on the watch is loaded here in a bare context holding only the host the watch gives it. */
const out = join(mkdtempSync(join(tmpdir(), "watch-")), "runtime.js");
const pkg = (id: string) => JSON.stringify(parsePackage(JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8"))));
type Tree = { t: string; kids?: Tree[]; rows?: { node: Tree; acts: { label: string; ev: number }[] }[]; label?: string; ev?: number; text?: string };
const find = (n: Tree, f: (n: Tree) => boolean): Tree[] => [...(f(n) ? [n] : []), ...(n.kids ?? []).flatMap((k) => find(k, f)), ...(n.rows ?? []).flatMap((r) => find(r.node, f))];

/** What the apps' files bring, as if saved here before: rows to work on. */
const filled = () => Object.fromEntries(carried().map((id) => [`data:${id}`, JSON.stringify(initialData(JSON.parse(pkg(id))))]));
function boot(store: Record<string, string> = filled()) {
  const ctx = vm.createContext({ host: { get: (k: string) => store[k] ?? null, set: (k: string, v: string) => void (store[k] = v), now: () => Date.now(), random: Math.random, fetch: () => undefined }, console, queueMicrotask }); // quickjs-ng has queueMicrotask; a bare vm context does not
  vm.runInContext(readFileSync(out, "utf8"), ctx);
  return { w: (ctx as { utopiaWatch: Record<string, (...a: unknown[]) => unknown> }).utopiaWatch, store };
}
const screen = (w: ReturnType<typeof boot>["w"]) => JSON.parse(w.screen() as string) as { tree: Tree; canBack: boolean };

/** The apps a watch carries. */
const carried = () => readdirSync("apps").filter((f) => f.endsWith(".utopia.json") && (JSON.parse(readFileSync(`apps/${f}`, "utf8")).utopia.targets?.devices ?? []).includes("watch")).map((f) => f.replace(".utopia.json", ""));
describe("the watch runtime bundle", () => {
  beforeAll(() => void execFileSync("node", ["scripts/watch-bundle.mjs", out]), 60_000);

  it("stays small enough for a wrist", () => expect(statSync(out).size).toBeLessThan(900 * 1024));

  it("sends an app that works with money to the phone instead of showing a wrong or empty sum", () => {
    const { w } = boot();
    w.open(pkg("trip-budget"));
    expect(screen(w).tree).toEqual({ t: "fallback", text: "Open this on your phone" });
  });

  it("drops what the phone deleted, so it is not sent back to it", () => {
    const { w } = boot();
    w.open(pkg("habits"));
    const mine = JSON.parse(w.data() as string).habits;
    w.merge(JSON.stringify({ habits: mine, extra: [{ id: "x1" }] }));
    expect(w.merge(JSON.stringify({ habits: mine }))).toBe("1");
    expect(JSON.parse(w.data() as string)).not.toHaveProperty("extra");
  });

  it("opens an app on its own data and draws a list of boxes", () => {
    const { w } = boot();
    w.open(pkg("habits"));
    const t = screen(w).tree;
    expect(find(t, (n) => n.t === "list").length).toBe(2); // the habits and, under its tab, the days
    expect(find(t, (n) => n.label === "⬜️").length).toBeGreaterThan(0);
  });
  it("starts empty the first time: the examples of an app's file are nobody's habits or tasks", () => {
    const { w } = boot({});
    w.open(pkg("habits"));
    expect(JSON.parse(w.data() as string).habits).toEqual([]);
    const named = () => find(screen(w).tree, (n) => /Drink water/.test(n.label ?? n.text ?? "")).map((n) => [n.t, n.label]);
    expect(named()).toEqual([["button", "+ Drink water"]]); // a habit to start with is offered, never shown as one
    w.merge(JSON.stringify({ habits: [{ id: "p1", name: "Stretch" }] })); // the phone's own come in as before
    expect(JSON.parse(w.data() as string).habits).toEqual([{ id: "p1", name: "Stretch" }]);
    expect(named()).toEqual([]); // the app hides what it offers once there is a habit (`visible`), and so does the watch
  });
  it("shows no empty box in any app a watch carries", () => {
    const ids = carried();
    expect(ids).toEqual(expect.arrayContaining(["habits", "todo-daily-focus"]));
    for (const id of ids) {
      const { w } = boot(); w.open(pkg(id));
      expect([id, find(screen(w).tree, (n) => n.kids?.length === 0)]).toEqual([id, []]);
    }
  });
  it("says nothing on opening, and no function or op by its name when a button needs the phone", async () => {
    const buttons = (n: Tree): number[] => find(n, () => true).flatMap((x) => [...(x.ev ? [x.ev] : []), ...(x.rows ?? []).flatMap((r) => r.acts.map((a) => a.ev))]), said: string[] = [];
    for (const id of carried()) {
      const start = async () => { const { w } = boot(); w.open(pkg(id)); await new Promise((r) => setTimeout(r)); return { w, s: JSON.parse(w.screen() as string) as { tree: Tree; said: string } }; };
      const { s } = await start();
      expect([id, s.said]).toEqual([id, ""]);
      for (const ev of buttons(s.tree)) { const { w } = await start(); await w.act(ev); said.push((JSON.parse(w.screen() as string) as { said: string }).said); }
    }
    expect(said).toContain("Stopped halfway: The rest needs your phone");
    expect(said.filter((x) => /doesn't know|isn't available/.test(x))).toEqual([]);
  });
  it("shows the tasks of a to-do app, and offers nothing that deletes or can't go on without typing", async () => {
    const labels = (id: string) => { const { w } = boot(); w.open(pkg(id)); const t = screen(w).tree; return { t, all: find(t, () => true).flatMap((n) => [n.t === "button" ? n.label : "", ...(n.rows ?? []).flatMap((r) => r.acts.map((a) => a.label))]).filter(Boolean) }; };
    const todo = labels("todo-daily-focus"), rows = find(todo.t, (n) => n.t === "list")[0]!.rows!, habits = labels("habits").all;
    expect([rows.length > 0, find(rows[0]!.node, (n) => !!n.text).length > 0, rows[0]!.acts.map((a) => a.label)]).toEqual([true, true, ["Done"]]);
    for (const gone of ["+ Task", "Add", "Edit"]) expect(todo.all).not.toContain(gone); // a new task, a quick one and an edit all want a title typed
    for (const gone of ["New habit", "Delete habit"]) expect(habits).not.toContain(gone);
    expect(habits).toEqual(expect.arrayContaining(["⬜️", "+1", "Skip today", "Edit"]));
  });
  it("closes the form of an edit it kept and says what is left for the phone", async () => {
    const P = (p: string) => ({ "@path": p }), B = (id: string, child: string, name: string) => ({ id, component: "Button", child, action: { event: { name } } }), T = (id: string, text: string) => ({ id, component: "Text", text });
    const app = { name: "Rem", utopia: { v: 1, id: "rem", actions: {
      edit: [{ set: "/draft", to: { title: "Pay rent" } }, { go: "form" }],
      save: [{ patch: "/tasks", id: "a", with: { title: P("/draft/title") } }, { native: "notify", args: { title: "x", at: "2027-03-01" } }, { reset: "/draft" }, { back: true }, { toast: "Saved" }],
    } }, messages: [
      { version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { tasks: [{ id: "a", title: "Old" }], draft: {} }, components: [{ id: "root", component: "Column", children: ["b"] }, B("b", "bt", "edit"), T("bt", "Edit")] } },
      { version: "1.0", createSurface: { surfaceId: "form", catalogId: "https://utopia.dev/catalog/v1", components: [{ id: "root", component: "Column", children: ["s"] }, B("s", "st", "save"), T("st", "Save")] } }] };
    const { w } = boot(); w.open(JSON.stringify(app));
    const tap = async (label: string) => w.act(find(screen(w).tree, (n) => n.label === label)[0]!.ev!);
    expect([await tap("Edit"), screen(w).canBack]).toEqual(["ok", true]);
    await tap("Save");
    const s = JSON.parse(w.screen() as string) as { canBack: boolean; said: string }, d = JSON.parse(w.data() as string) as { tasks: { title: string }[]; draft: object };
    expect([d.tasks[0]!.title, d.draft, s.canBack, s.said]).toEqual(["Pay rent", {}, false, "The rest needs your phone"]);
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
    expect(JSON.parse(w.data() as string).$conflicts).toEqual([{ path: ["habits", mine.id, "streak"], mine: mine.streak, theirs: 99, at: expect.any(Number) }]);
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

  it("data for an app whose file is not here yet leaves the last opened app alone and waits", () => {
    const { w, store } = boot();
    w.open(pkg("todo-daily-focus"));
    const was = w.data();
    w.hold("habits", JSON.stringify({ habits: [{ id: "h9", name: "Swim" }] }));
    expect(w.data()).toBe(was);
    w.open(pkg("habits"));
    expect(w.data()).toContain("Swim");
    expect(JSON.parse(store["data:todo-daily-focus"] ?? "{}")).not.toHaveProperty("habits");
    expect(/func mergeIn[\s\S]*?\n {2}\}/.exec(readFileSync("targets/watch/Runtime.swift", "utf8"))![0]).not.toContain("open(id)"); // the Apple Watch holds it, as Wear does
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
