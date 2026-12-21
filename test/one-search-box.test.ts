// The one box (owner rule): the global input (Find: sidebar button, ⌘K) is the only place to search for an app by name.
// Discover must not carry a second "Search apps" field, and no shell screen may show two search-like fields at once.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

type Node = { id?: string; component?: string; placeholder?: unknown; "@accessibility"?: { label?: unknown } };
const DIR = "apps/system";
const screens = readdirSync(DIR).filter((f) => f.endsWith(".utopia.json")).map((f) => [f.replace(".utopia.json", ""), JSON.parse(readFileSync(`${DIR}/${f}`, "utf8"))] as const);
type Pkg = { messages?: { createSurface?: { components?: Node[] } }[] };
const surfaces = (pkg: Pkg) => (pkg.messages ?? []).map((m) => (m.createSurface?.components ?? []).filter((c) => c.component === "TextField"));
const fields = (pkg: Pkg) => surfaces(pkg).flat();
const text = (v: unknown) => (typeof v === "string" ? v : "");
const searchLike = (c: Node) => /^search\b/i.test(text(c.placeholder)) || /^search\b/i.test(text(c["@accessibility"]?.label));

describe("one global search box", () => {
  it("Discover has no text field of its own: apps are found from the global box", () => {
    const d = screens.find(([id]) => id === "discover")![1];
    expect(fields(d).filter(searchLike).map((c) => c.id)).toEqual([]);
    expect(readFileSync(`${DIR}/discover.utopia.json`, "utf8")).not.toMatch(/"Search apps"/);
  });
  it("no shell screen shows more than one search-like field", () => {
    for (const [id, pkg] of screens) surfaces(pkg).forEach((s, i) => expect(s.filter(searchLike).length, `${id} surface ${i}`).toBeLessThanOrEqual(1));
  });
});
