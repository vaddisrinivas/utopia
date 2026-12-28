// The 2D, 3D and AR chips pick by a game's kinds only, not by any field that happens to hold those letters.
import { expect, it } from "vitest";
import { utopiaFunctions } from "@utopia/runtime/functions";
import page from "../apps/system/games.utopia.json";

const list = [
  { name: "Hearts", tagline: "cards", meta: "", kinds: "2D", playKind: "primary", pin: "Pin to home" },
  { name: "Chess", tagline: "board", meta: "", kinds: "2D 3D AR online", playKind: "primary", pin: "Pin to home" },
];
const names = (kind: string, q: string) => {
  const data: Record<string, unknown> = { "/$sys/games/list": list, "/q": q, "/kind": kind };
  for (const [at, c] of Object.entries(page.utopia.data.computed).slice(0, -1) as [string, { args: Record<string, unknown> }][]) {
    const get = (v: unknown) => (v && typeof v === "object" && "@path" in v ? data[(v as { "@path": string })["@path"]] : v);
    data[at] = utopiaFunctions.filter!.run(Object.fromEntries(Object.entries(c.args).map(([k, v]) => [k, get(v)])) as never, {} as never);
  }
  return (data["/shown"] as typeof list).map((r) => r.name);
};

it("filters by kind, then by what is typed", () => {
  expect(names("AR", "")).toEqual(["Chess"]);
  expect(names("", "home")).toEqual([]);
  expect(names("2D", "hea")).toEqual(["Hearts"]);
});
