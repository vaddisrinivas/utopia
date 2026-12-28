// @vitest-environment jsdom
// Drawing on the web: a model thumbnail that failed is tried again and never kept, and a Rive animation starts with the app's values.
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ make: 0, bad: "" }));
vi.mock("@utopia/native/Scene3D.web", () => ({ createEngine: async (_: unknown, problem: (m: string) => void) => {
  if (!h.make++) throw new Error("no canvas");
  return { set: () => h.bad && problem(h.bad), snapshot: async () => "data:pic", dispose: () => undefined };
} }));

it("a thumbnail: a failed start is tried again, a model that didn't load isn't kept as a picture", async () => {
  const { thumb } = await import("@utopia/native/thumb3d.web");
  await expect(thumb("a", {} as never)).rejects.toThrow("no canvas");
  h.bad = "m: 404"; await expect(thumb("a", {} as never)).rejects.toThrow("404");
  h.bad = ""; expect(await thumb("a", {} as never)).toBe("data:pic");
});
// read, not run: the player requires its wasm, which node can't load
it("a Rive animation is given the app's values once it is loaded", () => expect(readFileSync("packages/native/RivePlayer.web.tsx", "utf8")).toMatch(/EventType\.Load, .*give\(r, machine, latest\.current\)/));
