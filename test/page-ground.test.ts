// A phone slides and fades whole screens over each other: each needs a ground of its own, or both pages show at once.
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";

const os = vi.hoisted(() => ({ is: "web" }));
vi.mock("react-native", async (orig) => { const o = await orig<typeof import("react-native")>(); return { ...o, Platform: { ...o.Platform, get OS() { return os.is; } } }; });

it.each(["android", "ios", "web"].flatMap((at) => ["glass", "spatial", "bento", "classic"].map((look) => [at, look] as const)))("%s, %s: a screen on a phone never lets the one under it through", async (at, look) => {
  vi.resetModules();
  os.is = at;
  const kept = new Map([["utopia:look", look]]);
  vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: () => undefined, removeItem: () => undefined });
  const { theme } = await import("@utopia/theme/theme"), { ambient, ground } = theme.look;
  expect(ground.backgroundColor).toMatch(at === "web" && ambient ? /^transparent$/ : /^#[0-9a-f]{6}$/i);
  vi.unstubAllGlobals();
});
it("the screens and their bars are painted with it", () => {
  const src = readFileSync("src/app/_layout.tsx", "utf8");
  expect(src).toContain("contentStyle: ground,");
  expect(src).toMatch(/clear = ground\.backgroundColor;[^]*headerStyle: \{ backgroundColor: clear \}/);
});
