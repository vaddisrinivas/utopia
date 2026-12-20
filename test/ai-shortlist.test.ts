// The deterministic family shortlist: for the reference set's apps (the target's own variant left out), the true family is in the top 3.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { families } from "../packages/ai/family";
import { shortlist } from "../packages/ai/shortlist";
import { loadApps } from "../eval/reference/pick";

const items = JSON.parse(readFileSync("eval/reference/set.json", "utf8")).items as { id: string; prompt: string }[];
const fam = new Map(loadApps().map((a) => [a.id, a.family]));

describe("family shortlist", () => {
  it("has the true family in the top 3 for a floor of the catalog apps (leave-one-out: the app's own variant is not used)", () => {
    const apps = loadApps().filter((a) => families().includes(a.family) && a.description), hit = (k: number) => apps.filter((a) => shortlist(a.description, k, a.id).includes(a.family)).length;
    console.log(`shortlist hit rate top3 ${hit(3)}/${apps.length}, top5 ${hit(5)}/${apps.length}; of the 60 set apps ${items.filter((i) => fam.get(i.id) !== "none").length} have a family`);
    expect(apps.length).toBeGreaterThan(50);
    expect(hit(3) / apps.length).toBeGreaterThan(0.35);
  });
  it("is deterministic, at most k long, and a subset of the families", () => {
    const a = shortlist("track my monthly budget and bills"), b = shortlist("track my monthly budget and bills");
    expect(a).toEqual(b);
    expect(a.length).toBe(3);
    expect(a.every((f) => families().includes(f))).toBe(true);
  });
  it("gives the full list when no word matches (no signal)", () => { expect(shortlist("zzqx qqvv")).toEqual(families()); });
});
