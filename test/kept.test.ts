// The kept apps (ADR 0187, packages/device/curated.json): each is there with its reason, the starters are among them, and nothing any app uses goes without a tested app.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
// @ts-expect-error tsx-only script path
import { uncovered, users } from "../scripts/kept.mts";
import { KEPT, catalogV2 } from "../scripts/lib/catalog";
import { drawn } from "./support/drawn";

const json = (f: string) => JSON.parse(readFileSync(f, "utf8"));
it("each kept app ships and says why it is kept; every starter is one", () => {
  const ids = json("packages/device/curated.json").ids as Record<string, string>;
  expect(Object.entries(ids).filter(([id, why]) => !existsSync(`apps/${id}.utopia.json`) || !why.trim())).toEqual([]);
  expect((json("packages/runtime/starters.json").ids as string[]).filter((id) => !KEPT.has(id))).toEqual([]);
});
it("every family and every part of Utopia an app uses is used by a kept app", () => {
  const by = users(catalogV2());
  expect(uncovered(by, KEPT), "add an app that uses it to packages/device/curated.json").toEqual([]);
  expect(uncovered(by, new Set([...KEPT].filter((id) => id !== "clip-trimmer")))).toContain("component:Waveform (clip-trimmer)"); // the check sees a loss
});
it("nothing kept apps use is lost unseen: the list is written down, so the last user of a part going shows as a change", async () => {
  const by: Map<string, string[]> = users(catalogV2());
  await expect([...by].filter(([, ids]) => ids.some((id) => KEPT.has(id))).map(([f]) => f).sort().join("\n") + "\n").toMatchFileSnapshot("kept-features.txt");
});
it("every kept app is drawn, in one of the shards that run", () => {
  const ids = catalogV2().map((p) => p.utopia.id), shards = readdirSync("test").filter((f) => /^apps\.\d+\.test\.tsx$/.test(f)).map((f) => /APPS_SHARD = "(.+?)"/.exec(readFileSync(`test/${f}`, "utf8"))![1]);
  expect(shards.flatMap((s) => drawn(ids, s)).sort()).toEqual([...KEPT].sort());
  expect(readFileSync("test/apps-run.tsx", "utf8")).toMatch(/describe\.each\(mine\)/); // and that runner draws what it is handed
});
