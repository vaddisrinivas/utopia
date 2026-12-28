// @no-shell
// The web build's bundled.web.ts must export everything bundled.ts does that screens import: a missing PRESET_BASE froze Create on web.
import { expect, it, vi } from "vitest";
import * as web from "@utopia/runtime/bundled.web";

it("exports PRESET_BASE (empty: no presets bundled on web) and the catalog", () => {
  expect(web.PRESET_BASE).toEqual({});
  expect(typeof web.catalog).toBe("function");
});

it("a games list that failed to load is asked for again; one that isn't published is not", async () => {
  const app = { name: "A", description: "", utopia: { v: 1, id: "a" }, url: "a.json" };
  for (const [first, then] of [[() => { throw new TypeError("offline"); }, ["a", "g"]], [() => new Response("", { status: 404 }), ["a"]]] as const) {
    vi.resetModules();
    let up = false;
    vi.stubGlobal("fetch", async (u: string) => (String(u).includes("catalog-games") ? (up ? Response.json({ apps: [{ ...app, utopia: { v: 1, id: "g" } }] }) : first()) : Response.json({ apps: [app] })));
    const { catalog } = await import("@utopia/runtime/bundled.web");
    expect((await catalog()).map((p) => p.utopia.id)).toEqual(["a"]);
    up = true;
    expect((await catalog()).map((p) => p.utopia.id)).toEqual(then);
  }
  vi.unstubAllGlobals();
});
