// A shared app sends what its people made, never one person's search words, filters or timers (they live under /ui).
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { offScreen } from "@utopia/runtime/session/shared";
import { initialData } from "@utopia/runtime/package";
import { isObj } from "@utopia/util/obj";
import { compile } from "../scripts/lib/catalog";

const CASES: [app: string, mine: Record<string, unknown>][] = [
  ["fitness", { "/ui/hiit/q": "swing", "/ui/hiit/f": ["Legs"], "/ui/hiit/mq": "row", "/ui/hiit/end": "t", "/ui/hiit/mode": "work", "/ui/run/q": "long", "/ui/run/end": "t", "/ui/yoga/q": "flow", "/ui/yoga/pf": ["Standing"], "/ui/yoga/end": "t", "/ui/end": "t" }],
  ["workspace", { "/ui/span": ["7"] }],
];
type C = { component?: string; label?: unknown; value?: { "@path"?: string } };
const parts = (v: unknown): C[] => (Array.isArray(v) ? v.flatMap(parts) : isObj(v) ? [v as C, ...Object.values(v).flatMap(parts)] : []);

describe.each(CASES)("%s", (app, mine) => {
  const pkg = compile(JSON.parse(readFileSync(`apps/${app}.utopia.json`, "utf8")));
  it("has every search box and these filters and timers under /ui", () => {
    const paths = parts(pkg.messages).flatMap((c) => (c.value?.["@path"]?.startsWith("/") ? [[String(c.label), c.value["@path"]]] : []));
    expect(paths.filter(([label, p]) => label === "Search" && !p.startsWith("/ui/"))).toEqual([]);
    const all = JSON.stringify(pkg);
    for (const p of Object.keys(mine)) expect(all, p).toContain(p);
  });
  it("sends none of it to the other people", () => {
    const sent = JSON.stringify(offScreen({ [app]: initialData(pkg) }, app, pkg)[app]);
    expect(Object.keys(JSON.parse(sent))).not.toContain("ui");
    expect(sent).not.toMatch(/"(q|mq|pq|span|end|mode)":/);
  });
});

it("Split's calculator for one bill on the spot stays with the person who uses it, and starts as before", () => {
  const pkg = compile(JSON.parse(readFileSync("apps/split-bills.utopia.json", "utf8"))), start = initialData(pkg);
  expect((start.ui as { quick?: unknown }).quick).toEqual({ bill: 0, tip: 18, people: 2, roundUp: false });
  expect(Object.keys(offScreen({ s: start }, "s", pkg).s)).not.toContain("quick");
  expect(JSON.stringify(pkg)).not.toMatch(/"\/quick\//);
});
