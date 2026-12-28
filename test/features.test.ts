// @no-shell
// @isolate: the native ops in the map are those registered in this process, and another test may have loaded the device's own list first
// The feature map (RELEASE-2.7 §17, ADR 0059): the tree in docs/reference/features.{md,json} is generated from the code, complete, and current.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error tsx-only script path
import { DEVICES, SHOWCASE, features, items, payload, render, totals, uncovered } from "../scripts/features.mts";

type Node = { feature: string; sub: string; leaf?: string; kind: string; id: string; devices: Record<string, string>; usedBy: string[] };
const { nodes, unmapped, apps } = features() as { nodes: Node[]; unmapped: string[]; apps: Record<string, string[]> };
const CELLS = ["native", "web", "fallback", "missing", "n/a"];

describe("feature map", () => {
  it("every native op maps to a feature", () => expect(unmapped).toEqual([]));
  it("covers every kind of feature the plan names", () => {
    const f = new Set(nodes.map((n) => n.feature));
    for (const want of ["Capabilities", "Components", "Native ops", "OS surfaces", "Triggers", "Connectors", "Actions", "Settings", "Shell commands", "Keyboard shortcuts", "Voice commands"]) expect(f.has(want), want).toBe(true);
  });
  it("is a tree: a leaf sits under a subfeature row, and ids are unique", () => {
    const subs = new Set(nodes.filter((n) => !n.leaf).map((n) => `${n.feature}/${n.sub}`));
    const loose = nodes.filter((n) => n.leaf && !subs.has(`${n.feature}/${n.sub}`) && !["Triggers", "Connectors", "Actions", "Settings", "Keyboard shortcuts", "Voice commands"].includes(n.feature));
    expect(loose.map((n) => `${n.feature}/${n.sub}/${n.leaf}`)).toEqual([]);
    const keys = nodes.map((n) => `${n.feature}/${n.sub}/${n.leaf ?? ""}`);
    expect(keys.filter((k, i) => keys.indexOf(k) !== i)).toEqual([]);
  });
  it("every row has a status on all eight device classes (and the car)", () => {
    for (const n of nodes) for (const d of DEVICES as readonly string[]) expect(CELLS, `${n.feature}/${n.id} on ${d}`).toContain(n.devices[d]);
  });
  it("reads every capability op and every Settings section", () => {
    const ops = JSON.parse(readFileSync("packages/spec/v2/capabilities.json", "utf8")).ops as { name: string }[];
    expect(nodes.filter((n) => n.kind === "capability-op").map((n) => n.id).sort()).toEqual(ops.map((o) => o.name).sort());
    expect(nodes.filter((n) => n.kind === "settings-section").length).toBeGreaterThan(20);
    expect(nodes.filter((n) => n.kind === "setting").length).toBeGreaterThan(100);
  });
  it("usedBy names only locked showcase apps, and finds the two that exist", () => {
    for (const n of nodes) for (const u of n.usedBy) expect(SHOWCASE).toContain(u);
    expect(apps.fitness.length).toBeGreaterThan(0);
    expect(nodes.some((n) => n.usedBy.includes("fitness"))).toBe(true);
    expect(nodes.some((n) => n.usedBy.includes("food"))).toBe(true);
  });
  it("totals add up", () => {
    const t = totals(nodes as never);
    expect(t.features).toBe(11);
    expect(t.uncovered).toBe(uncovered(nodes as never).length);
    expect(t.items).toBe(items(nodes as never).length);
    expect(t.uncovered).toBeLessThanOrEqual(t.items);
  });
  // generated files are made by `npx tsx scripts/features.mts`; when present they must be current
  it("the committed map is current: regenerate with `npx tsx scripts/features.mts`", () => {
    expect(readFileSync("docs/reference/features.md", "utf8")).toBe(render(nodes as never, apps));
    expect(readFileSync("docs/reference/features.json", "utf8")).toBe(JSON.stringify(payload(nodes as never, apps), null, 1) + "\n");
  });
});
