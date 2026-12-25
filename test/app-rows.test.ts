// @no-shell
// What a person sees at a glance in a made app: the rows keep the line 2.8.7 showed, and a tile says what it counts.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { utopiaFunctions as functions } from "@utopia/runtime/functions";
import { hook } from "@utopia/util/say";
import { derive, type Variant } from "../scripts/lib/familygen.mjs";

type Comp = { id: string; component: string; label?: unknown; text?: unknown; title?: unknown; value?: { "@path"?: string }; grid?: unknown; child?: unknown; children?: unknown; primary?: { label?: unknown }; item?: { title?: string; sub?: string; view?: string; meta?: (string | { field: string })[] } };
type App = { messages?: { createSurface?: { surfaceId?: string; components: Comp[] } }[] };
const app = (id: string) => JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")) as App;
const parts = (a: App) => (a.messages ?? []).flatMap((m) => m.createSurface?.components ?? []);
const ids = readdirSync("apps").filter((f) => f.endsWith(".utopia.json")).map((f) => f.slice(0, -12));

/** Every app as v2.8.7 shipped it, from the tag. */
const before = (() => {
  const dir = mkdtempSync(join(tmpdir(), "rows287-"));
  try {
    execFileSync("tar", ["-x", "-C", dir], { input: execFileSync("git", ["archive", "v2.8.7", "apps"], { maxBuffer: 1 << 29 }) });
    return new Map(ids.filter((id) => existsSync(join(dir, "apps", `${id}.utopia.json`))).map((id) => [id, JSON.parse(readFileSync(join(dir, "apps", `${id}.utopia.json`), "utf8")) as App]));
  } finally { rmSync(dir, { recursive: true, force: true }); }
})();
/** The fields a row's own texts read: {"@path": "note"} or "${note}" (a path that starts with "/" is not the row's). */
const read = (x: unknown): string[] => [...(JSON.stringify(x) ?? "").matchAll(/"@path":"([A-Za-z_]\w*)"|\$\{([A-Za-z_]\w*)\}/g)].map((m) => m[1] ?? m[2]);
const columns = (c: Comp) => (c.item?.meta ?? []).map((m) => (typeof m === "string" ? m : m.field));
/** What the lists of the first screen show of each row: the fields of `item`, or the texts of the row the app draws itself; a tick counts when the row's button says it (Done, Reopen). */
function shown(a: App): Set<string> {
  const home = (a.messages ?? []).filter((m) => m.createSurface?.surfaceId === "home").flatMap((m) => m.createSurface!.components), by = new Map(home.map((c) => [c.id, c])), out = new Set<string>();
  const walk = (id: string | undefined, seen: Set<string>): void => {
    const c = id === undefined ? undefined : by.get(id);
    if (!c || seen.has(c.id)) return;
    seen.add(c.id);
    for (const f of read([c.text, c.label, c.value, c.title])) out.add(f);
    for (const x of [c.child, ...(Array.isArray(c.children) ? c.children : [])]) if (typeof x === "string") walk(x, seen);
  };
  for (const c of home.filter((x) => x.component === "List" && !x.grid)) {
    for (const f of [c.item?.title, c.item?.sub, ...columns(c)]) if (f) out.add(f);
    for (const f of read(c.primary?.label)) out.add(f);
    walk(c.item?.view, new Set()); walk((c.children as { componentId?: string } | undefined)?.componentId, new Set());
  }
  return out;
}
const table = (a: App) => new Set(parts(a).filter((c) => c.grid).flatMap(columns));
/** Gone on purpose. `depth` is how far an outline's row is set in, not something to read. Café Stock's table went when its numbers became entries (typing over one would undo another device's count). */
const MEANT: Record<string, string[]> = { "parent-contacts": ["depth"] }, NO_TABLE = ["cafe-stock"];

describe("rows and tiles of the made apps", () => {
  it("every field a row showed in 2.8.7 is still in the rows", () => {
    expect(before.size).toBeGreaterThan(900);
    const gone = [...before].flatMap(([id, old]) => { const now = shown(app(id)); return [...shown(old)].filter((f) => !now.has(f) && !MEANT[id]?.includes(f)).map((f) => `${id}: ${f}`); });
    expect(gone).toEqual([]);
  });
  it("every column a table had in 2.8.7 is still there", () => {
    const gone = [...before].filter(([id]) => !NO_TABLE.includes(id)).flatMap(([id, old]) => { const now = table(app(id)); return [...table(old)].filter((f) => !now.has(f)).map((f) => `${id}: ${f}`); });
    expect(gone).toEqual([]);
  });
  it("a tile that counts the rows names them, never \"Total\"", () => {
    const bad = ids.filter((id) => parts(app(id)).some((c) => c.component === "Stat" && c.value?.["@path"] === "/view/s/count" && c.label === "Total"));
    expect(bad).toEqual([]);
  });
  it("a long text stays out of the rows unless the app asks for it, and takes no other field's place", () => {
    const f = (key: string, type: string, line?: boolean) => ({ key, label: key, type, ...(line ? { line } : {}) });
    const meta = (line: boolean) => derive({ family: "notes", id: "x", name: "X", icon: "", color: "", desc: "", item: "recommendation", items: "recommendations", seed: [], fields: [f("t", "text"), f("a", "text"), f("n", "longtext", line), f("b", "text"), f("c", "text"), f("d", "text"), f("e", "text")] } as unknown as Variant);
    expect(meta(false).meta).toEqual(["a", "b", "c", "d"]);
    expect(meta(true).meta).toEqual(["a", "n", "b", "c", "d"]);
    expect(meta(true).gridMeta.map((m: { field: string }) => m.field)).toEqual(["a", "n", "b", "c", "d", "e"]);
    expect(meta(true).stats[0].label).toBe("Recommendations");
  });
});

describe("the chip for every folder", () => {
  const was = hook.w, chips = (all?: unknown) => (functions.folders.run({ list: [{ folder: "Work/Plans" }], field: "folder", ...(all === undefined ? {} : { all }) } as never, {} as never) as { label: string }[]).map((x) => x.label);
  afterEach(() => { hook.w = was; });
  it("reads All, in the person's language, when an app passes all: true", () => {
    expect(chips(true)).toEqual(["All", "Work", "Work › Plans"]);
    hook.w = (s) => (s === "All" ? "Todo" : s);
    expect(chips(true)[0]).toBe("Todo");
  });
  it("keeps an app's own words, and has no such chip for false or nothing", () => {
    expect(chips("All folders")[0]).toBe("All folders");
    expect([chips(false), chips()]).toEqual([["Work", "Work › Plans"], ["Work", "Work › Plans"]]);
  });
});
