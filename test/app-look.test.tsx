// @vitest-environment jsdom
// ADR 0155: an app's own page colours for light and for dark.
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { check, lint } from "@utopia/runtime/package";

const disk = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => disk.get(k) ?? null, setItem: (k: string, v: string) => void disk.set(k, String(v)), removeItem: (k: string) => void disk.delete(k) } });
const sand = { bg: "#f5ecd7", text: "#1b1b1b", muted: "#4a4438", accent: "#8a4b08" }, night = { bg: "#001018", text: "#e8f4f8", muted: "#9fb8c2" };
const page = async (mode: "light" | "dark", look: object | undefined, keys: Record<string, string> = {}) => {
  cleanup(); disk.clear(); disk.set("utopia:theme", mode);
  for (const [k, v] of Object.entries(keys)) disk.set(k, v);
  vi.resetModules();
  const { AppLookProvider, Ink } = await import("@utopia/core/look"), { HeadPrimary, PublishHead, PublishTabs, SideTabs, useChrome } = await import("@utopia/core/chrome"), { useContext } = await import("react");
  const Kid = () => <i data-testid="kid" data-ink={JSON.stringify(useContext(Ink))} />;
  const act = { key: "p", label: "+ Item", on: true, run: () => undefined }, Side = () => <SideTabs tabs={useChrome().tabs} accent="#4338ca" />;
  const view = render(<><AppLookProvider name="x" color="#4338ca" look={look as never}><Kid /><PublishHead primary={act} extra={[]} /><PublishTabs tabs={[{ ...act, key: "t", label: "One" }]} /></AppLookProvider><HeadPrimary accent="#4338ca" text="#ffffff" /><Side /></>), kid = view.getByTestId("kid");
  return { button: getComputedStyle(view.getByRole("button", { name: "+ Item" })).backgroundColor, ink: JSON.parse(kid.dataset.ink!) as { bg: string; text: string; muted: string; accent: string } | null };
};
afterEach(cleanup);

it("the page takes the colours for the mode the person is in", async () => {
  const day = await page("light", { light: sand, dark: night }), dusk = await page("dark", { light: sand, dark: night });
  expect([day.ink!.bg, day.ink!.text]).toEqual(["#f5ecd7", "#1b1b1b"]);
  expect([dusk.ink!.bg, dusk.ink!.text]).toEqual(["#001018", "#e8f4f8"]);
});
it("the header's main action takes the page's accent, not the app's colour", async () => {
  expect((await page("light", { light: sand })).button).toBe("rgb(138, 75, 8)");
  expect((await page("light", undefined)).button).toBe("rgb(67, 56, 202)");
});
it("no colours for this mode, or none at all: the page is drawn as before", async () => {
  expect((await page("dark", { light: sand })).ink).toBeNull();
  expect((await page("light", undefined)).ink).toBeNull();
});
it("text that is hard to read on the page or on a card is never used", async () => {
  expect((await page("light", { light: { bg: "#f5ecd7", text: "#c8c0a8" } })).ink).toBeNull();
  expect((await page("light", { light: { bg: "#000000", text: "#ffffff" } })).ink).toBeNull(); // white words would vanish on the white cards
});
it("the person's own choices win: high contrast, e-ink and an installed theme pack", async () => {
  const look = { light: sand };
  expect((await page("light", look, { "utopia:highContrast": "on" })).ink).toBeNull();
  expect((await page("light", look, { "utopia:eink": "on" })).ink).toBeNull();
  expect((await page("light", look, { "utopia:themePack": "o", "utopia:themePacks": JSON.stringify({ o: { name: "O", light: { bg: "#ffffff" } } }) })).ink).toBeNull();
});
it("the file is checked: a wrong mode or colour is named", async () => {
  const app = (look: unknown) => ({ name: "A", description: "", utopia: { v: 1, id: "a", permissions: [], look }, messages: [{ version: "1.0", createSurface: { surfaceId: "main", catalogId: "https://utopia.dev/catalog/v1", components: [{ id: "root", component: "Text", text: "Hi" }] } }] });
  const bad = (look: unknown) => check(app(look) as never, false, true);
  expect(bad({ light: sand, dark: night })).toEqual([]);
  expect(bad({ light: { bg: "red", text: "#000000" } })).toEqual([expect.stringMatching(/look\.light\.bg/)]);
  expect(bad({ light: { bg: "#ffffff" } })).toEqual([expect.stringMatching(/look\.light\.text/)]);
  expect(bad({ dim: sand })).toEqual([expect.stringMatching(/look\.dim/)]);
  expect(lint(app({ light: sand }) as never).filter((l) => /look/.test(l))).toEqual([]);
});
