// Sync and folders cannot carry a key "", "__proto__" or NUL+"o": an import renames them on the way in, a write from a page refuses them.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { toImport } from "@utopia/import";
import { parseCsvRows } from "@utopia/runtime/formats/csv";
import { parsePackage } from "@utopia/runtime/package";
import { answer } from "@utopia/runtime/bridge";
import { AppRuntime } from "@utopia/runtime/runtime";
import { seed, snapshot } from "@utopia/runtime/session/crdt";

const pkg = parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")));
const synced = (items: unknown[]) => (snapshot(seed({ habits: items } as never)) as { habits: Record<string, unknown>[] }).habits;
const imported = (rows: Parameters<typeof toImport>[3]) => synced(toImport(pkg, { habits: [{ id: "1", name: "x" }] }, "habits", rows).items)[0]!.$raw;

describe("names a sync would lose", () => {
  it("keeps every column of a CSV through a sync, also two that end up with one name", () => {
    expect(imported(parseCsvRows("name,__proto__,_proto_,\u0000o\nRun,a,b,c"))).toEqual({ columns: { "_proto_ 2": "a", _proto_: "b", o: "c" } });
  });
  it("keeps a source record with an empty name through a sync, at every depth", () => {
    expect(imported([{ name: "Run", $raw: { deep: [{ "": "x", title: "t" }] } }])).toEqual({ record: { deep: [{ "(no name)": "x", title: "t" }] } });
  });
  it("refuses such a name in a value a page writes, not in data from your own devices", async () => {
    const rt = new AppRuntime(pkg, undefined, { save: () => undefined, toast: () => undefined });
    const set = async (value: unknown) => JSON.parse((await answer(rt, { utopia: 1, id: 1, op: "set", path: "/note", value }))!);
    for (const bad of [{ "": 1 }, [{ a: JSON.parse('{"__proto__":{}}') }], { a: { "\u0000o": [] } }]) expect(await set(bad)).toMatchObject({ ok: false, error: "A name can't be empty or __proto__. Choose another name." });
    expect(rt.read("/note")).toBeNull();
    expect(await set({ a: "fine" })).toMatchObject({ ok: true });
    expect(rt.read("/note")).toEqual({ a: "fine" });
    rt.write("/note", { "": 1 }); // the watch hands over what it holds
    expect(rt.read("/note")).toEqual({ "": 1 });
  });
});
