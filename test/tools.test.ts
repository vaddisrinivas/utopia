import { expect, it } from "vitest";
import { ALL, TOOLS } from "../src/utopia/tools";
import { testTools } from "./toolHarness";

it("no two tools share an id", () => expect(TOOLS.size).toBe(ALL.length));
testTools(TOOLS.values());

it("only an unmodified built-in tool app counts as built in", async () => {
  const { toolApps, isToolApp } = await import("../src/utopia/tools/app");
  const a = toolApps()[0];
  expect(isToolApp(JSON.parse(JSON.stringify(a)))).toBe(true);
  expect(isToolApp({ ...a, utopia: { ...a.utopia, permissions: ["contacts"] } } as typeof a)).toBe(false);
});

it("out-of-date installed tool apps are refreshed to the built-in version", async () => {
  const { toolApps, refreshToolApps } = await import("../src/utopia/tools/app");
  const cur = toolApps()[0], old = { ...cur, utopia: { ...cur.utopia, actions: { run: [] } } } as typeof cur, other = { ...cur, utopia: { ...cur.utopia, id: "notes" } } as typeof cur;
  const store = new Map([[old.utopia.id, old], ["notes", other]]);
  const lib = { all: () => [...store.values()], install: (p: typeof cur) => void store.set(p.utopia.id, p) };
  expect(refreshToolApps(lib)).toBe(1);
  expect(store.get(cur.utopia.id)).toBe(cur);
  expect(refreshToolApps(lib)).toBe(0);
});

it("merged duplicates are hidden and each points at a tool that exists", async () => {
  const { MERGED } = await import("../src/utopia/tools");
  for (const [gone, kept] of Object.entries(MERGED)) {
    expect(TOOLS.has(gone), gone).toBe(false);
    expect(TOOLS.has(kept), kept).toBe(true);
  }
});
