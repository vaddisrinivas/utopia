// A game opens from the file publish.mts wrote: `--kind games public/catalog-games` puts each engine at games/<id>/entry.json.
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";

vi.mock("react-native", async (orig) => ({ ...(await orig<typeof import("react-native")>()), AccessibilityInfo: { isReduceTransparencyEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, ...(({ Platform: { OS: "web" } })) }));
vi.mock("@utopia/device/device", () => ({ read: vi.fn(), write: vi.fn() })); // the device's storage pulls in Expo's runtime, which a plain node test can't load
vi.mock("../src/games/store", () => ({ backendFor: vi.fn() }));
const { entryUrl } = await import("../src/games/hub");
const { ENGINES } = await import("../games/catalog");

it("the hub asks for an engine where publishing put it", () => {
  const e = ENGINES[0];
  expect(entryUrl(e, "")).toBe(`/catalog-games/games/${e.id}/entry.json`);
  expect(readFileSync("scripts/publish.mts", "utf8")).toContain("`${dir}/games/${folder}`");
  expect(readFileSync("scripts/pages.mjs", "utf8")).toContain('"catalog-games"');
});
