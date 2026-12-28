// @vitest-environment jsdom
// An app's tabs keep their icons in every language: a translated name says nothing to the English word list, the screen it opens does.
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
vi.mock("expo", async () => ({ ...(await import("expo-modules-core")), requireOptionalNativeModule: () => null, reloadAppAsync: async () => undefined, isRunningInExpoGo: () => false, requireNativeView: () => () => null }));
vi.mock("@utopia/ui/glyph", async (orig) => ({ ...(await orig<object>()), glyph: (name: string) => <i data-icon={name} /> }));
Object.defineProperty(document.documentElement, "clientWidth", { configurable: true, get: () => 390 });
Object.defineProperty(document.documentElement, "clientHeight", { configurable: true, get: () => 844 });
const { AppView } = await import("@utopia/core/AppView"), { AppRuntime } = await import("@utopia/runtime/runtime"), { CATALOG_ID } = await import("@utopia/runtime/package"), { parseV1 } = await import("./support/v1");
const { Hoist, TabBar, useChrome } = await import("@utopia/core/chrome");
afterEach(cleanup);

const Bar = () => <TabBar tabs={useChrome().tabs} accent="#000" more={() => undefined} />;
const drawn = async (names: Record<string, string>) => {
  const ids = Object.keys(names), pkg = parseV1({ name: "t", description: "t", utopia: { v: 1, id: "t" }, messages: ["home", ...ids].map((surfaceId) => ({ version: "1.0", createSurface: { surfaceId, catalogId: CATALOG_ID, components: [{ id: "root", component: "Column", children: ["nav"] }, { id: "nav", component: "List", direction: "horizontal", children: ids.map((i) => `n_${i}`) },
    ...ids.flatMap((i) => [{ id: `n_${i}`, component: "Button", variant: "borderless", child: `t_${i}`, action: { event: { name: "go", context: { to: i } } } }, { id: `t_${i}`, component: "Text", text: names[i] }])] } })) });
  render(<><Hoist.Provider value><AppView runtime={new AppRuntime(pkg, undefined, { save: () => undefined })} /></Hoist.Provider><Bar /></>);
  await act(() => new Promise((r) => setTimeout(r, 0)));
  return screen.getAllByRole("tab").map((t) => t.querySelector("[data-icon]")!.getAttribute("data-icon"));
};
it("in Arabic as in English", async () => {
  expect(await drawn({ recipes: "الوصفات", plan: "الخطة", shop: "Shop" })).toEqual(["silverware-fork-knife", "calendar-month-outline", "cart-outline"]);
});
it("the English words still come first, and a name nobody knows is a dot", async () => {
  expect(await drawn({ plan: "Budget", zz: "Zz" })).toEqual(["target", "circle-medium"]);
});
