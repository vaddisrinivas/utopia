import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ALL, TOOLS } from "../packages/tools";
import { testTools } from "./toolHarness";
import "../packages/tools/register"; // the built-in tools, as the app plugs them in

it("no two tools share an id", () => expect(TOOLS.size).toBe(ALL.length));
// The playground stops a program at a number of steps or after 10 s of clock, whichever is first. Its cases are about the steps (the clock has its own test,
// test/script-sandbox.test.ts): the clock stands still, so a slow or instrumented machine gets the same answer.
beforeEach(({ task }) => { if (task.suite?.name === "javascript-playground") vi.useFakeTimers({ toFake: ["Date"] }); });
afterEach(() => { vi.useRealTimers(); });
testTools(TOOLS.values());

it("only an unmodified built-in tool app counts as built in", async () => {
  const { toolApps, isToolApp } = await import("../packages/tools/app");
  const a = toolApps()[0];
  expect(isToolApp(JSON.parse(JSON.stringify(a)))).toBe(true);
  expect(isToolApp({ ...a, utopia: { ...a.utopia, permissions: ["contacts"] } } as typeof a)).toBe(false);
});

it("out-of-date installed tool apps are refreshed to the built-in version", async () => {
  const { toolApps, refreshToolApps } = await import("../packages/tools/app");
  const cur = toolApps()[0], old = { ...cur, utopia: { ...cur.utopia, actions: { run: [] } } } as typeof cur, other = { ...cur, utopia: { ...cur.utopia, id: "notes" } } as typeof cur;
  const store = new Map([[old.utopia.id, old], ["notes", other]]);
  const lib = { all: () => [...store.values()], install: (p: typeof cur) => void store.set(p.utopia.id, p) };
  expect(refreshToolApps(lib)).toBe(1);
  expect(store.get(cur.utopia.id)).toBe(cur);
  expect(refreshToolApps(lib)).toBe(0);
});

it("merged duplicates are hidden and each points at a tool that exists", async () => {
  const { MERGED } = await import("../packages/tools");
  for (const [gone, kept] of Object.entries(MERGED)) {
    expect(TOOLS.has(gone), gone).toBe(false);
    expect(TOOLS.has(kept), kept).toBe(true);
  }
});

it("packages/tools/list.json matches the tools (run: npx tsx scripts/tools-list.mts)", async () => {
  // @ts-expect-error tsx-only script path
  const { toolList } = await import("../scripts/tools-list.mts");
  const { default: list } = await import("../packages/tools/list.json");
  expect(list).toEqual(JSON.parse(JSON.stringify(toolList())));
});

it("packages/tools/catalog.json puts every tool in exactly one family (run: npx tsx scripts/tools-list.mts)", async () => {
  // @ts-expect-error tsx-only script path
  const { toolFam } = await import("../scripts/tools-list.mts");
  const { default: cat } = await import("../packages/tools/catalog.json");
  expect(cat.fam).toEqual(await toolFam());
  expect(Object.keys(cat.fam).sort()).toEqual([...TOOLS.keys()].sort());
});
