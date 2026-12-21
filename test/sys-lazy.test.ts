import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
// @ts-expect-error tsx-only script path
import { EAGER, ids, render } from "../scripts/gen-sys-apps.mts";
import { APPS, CAPS } from "../src/shell/sys/apps.gen";

// PERF3: every apps/system JSON except the first screen's (Home, its layout, Navigation) loads when first opened.
const files = readdirSync("apps/system").filter((f) => f.endsWith(".utopia.json")).map((f) => f.replace(/\.utopia\.json$/, ""));

describe("system apps load on demand", () => {
  it("the generated loader manifest lists every system app but the eager ones, and is current", () => {
    expect(ids()).toEqual(files.filter((id) => !EAGER.includes(id)).sort());
    expect(readFileSync("src/shell/sys/apps.gen.ts", "utf8")).toBe(render(ids()));
    expect(EAGER.length).toBeLessThanOrEqual(3);
  });
  it("a package is not there before load(), and is after; loading twice is one fetch", async () => {
    vi.resetModules();
    const { lazyApp } = await import("../src/shell/sys/lazyApp");
    const a = lazyApp("intro");
    expect(a.ready()).toBe(false);
    expect(() => a.get()).toThrow(/not loaded/);
    await a.load();
    expect(a.ready()).toBe(true);
    expect(a.get()).toBe((await lazyApp("intro").load(), lazyApp("intro").get())); // one cached package
    expect(a.get().utopia).toBeTruthy();
  });
  it("every lazy id resolves to a package, and the sys modules ask for exactly those ids (no static import of a lazy app's JSON)", async () => {
    for (const id of Object.keys(APPS)) {
      const pkg = (await APPS[id]()).default as { utopia?: { capabilities?: string[] } };
      expect(pkg.utopia, id).toBeTruthy();
      expect(CAPS[id], id).toEqual(pkg.utopia!.capabilities ?? []); // known before it loads
    }
    const src = readdirSync("src/shell/sys").filter((f) => f.endsWith(".ts")).map((f) => readFileSync(`src/shell/sys/${f}`, "utf8")).join("\n");
    expect([...src.matchAll(/lazyApp\("([\w-]+)"\)/g)].map((m) => m[1]).sort()).toEqual(Object.keys(APPS).sort());
    expect([...src.matchAll(/^import .* from ".*apps\/system\/([\w-]+)\.utopia\.json"/gm)].map((m) => m[1]).sort()).toEqual([...EAGER].sort());
  });
  it("native bundled.ts reads every require.context lazily (module runs when asked for, not at launch)", () => {
    const src = readFileSync("packages/runtime/bundled.ts", "utf8"), ctxs = [...src.matchAll(/require\.context\([^)]*\)/g)].map((m) => m[0]);
    expect(ctxs.length).toBe(5);
    for (const c of ctxs) expect(c, c).toMatch(/"lazy"\)$/);
  });
  it("the sealed DOM components keep the app's heavy modules out of their bundle (the 'use dom' www.bundle, PERF3)", () => {
    for (const f of ["src/games/Frame.dom.tsx", "src/games/Controller.dom.tsx"]) expect(readFileSync(f, "utf8"), f).not.toMatch(/strings\/localize/); // localize.ts imports ai/prompt: device, the catalog and every starter app would come into Frame and Controller
  });
});
