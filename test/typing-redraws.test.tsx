// @vitest-environment jsdom
// What a letter costs on the two pages that hold the whole catalogue. On an iPhone each letter of a pasted link drew every app card three times and built a thousand rows twice: about a second.
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { View } from "react-native";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

for (const m of ["expo-audio", "expo-battery", "expo-calendar/legacy", "expo-camera", "expo-clipboard", "expo-contacts/legacy", "expo-local-authentication", "expo-speech-recognition", "expo-document-picker", "expo-file-system", "expo-haptics", "expo-image-manipulator", "expo-image-picker", "expo-location", "expo-notifications", "expo-quick-actions", "expo-sensors", "expo-sharing", "expo-speech"]) vi.doMock(m, () => ({}));
vi.doMock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn(), setParams: vi.fn(), canDismiss: () => false }, usePathname: () => "/settings", useLocalSearchParams: () => ({}), useNavigation: () => ({ canGoBack: () => true }), Stack: { Screen: () => null } }));
vi.doMock("react-native-safe-area-context", () => ({ SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
const drawn = new Map<string, number>();
vi.doMock("@utopia/core/baseCatalog", async (orig) => {
  const real = await orig<typeof import("@utopia/core/baseCatalog")>();
  return { ...real, baseCatalog: () => { const base = real.baseCatalog(); return { ...base, components: Object.fromEntries(Object.entries(base.components).map(([k, C]) => [k, (p: { node: { componentId: string } }) => (drawn.set(p.node.componentId, (drawn.get(p.node.componentId) ?? 0) + 1), (C as (p: unknown) => unknown)(p))])) }; } };
});
const kept = (await import("@utopia/device/curated.json")).default.ids;
vi.doMock("@utopia/runtime/bundled", async (orig) => ({ ...(await orig<object>()), catalog: async () => Object.keys(kept).filter((id) => existsSync(`apps/${id}.utopia.json`)).map((id) => ({ ...JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8")), messages: [], url: `apps/${id}.utopia.json` })) }));
const built = vi.fn(), looked = vi.fn();
vi.doMock("@utopia/native/discover", async (orig) => { const real = await orig<typeof import("@utopia/native/discover")>(); return { ...real, rank: (l: never) => (built(), real.rank(l)) }; });
vi.doMock("@utopia/runtime/onebox", async (orig) => { const real = await orig<{ boxHits: (...a: unknown[]) => unknown }>(); return { ...real, boxHits: (...a: unknown[]) => (looked(), real.boxHits(...a)) }; });
const { SysApp } = await import("../src/shellui/sysHost"), { SYSTEM } = await import("../src/shell/sys/registry");
const calm = async () => { for (let was = "", same = 0, i = 0; i < 80 && same < 4; i++) { await act(() => new Promise((r) => setTimeout(r, 100))); const now = document.body.innerHTML; same = now === was ? same + 1 : 0; was = now; } };
beforeEach(() => localStorage.clear());
afterEach(cleanup);

/** Letters one by one, each drawn before the next, as fingers do it. */
const type = async (box: Element, text: string) => { for (let i = 1; i <= text.length; i++) await act(async () => { fireEvent.change(box, { target: { value: text.slice(0, i) } }); await new Promise((r) => setTimeout(r, 5)); }); };

it("a link typed into Discover draws no app card and doesn't build the catalogue again", async () => {
  await SYSTEM.discover!.load?.();
  const v = render(<SysApp id="discover" />);
  await calm();
  expect(drawn.get("appCard")).toBeGreaterThan(50);
  fireEvent.click(v.getByLabelText("Paste link"));
  await calm();
  drawn.clear(); built.mockClear();
  await type(v.container.querySelector("textarea")!, "https://example.com/app.json");
  await calm();
  expect(v.container.querySelector("textarea")!.value).toBe("https://example.com/app.json");
  expect(drawn.get("liveText")).toBeGreaterThan(0); // the note under the box came
  expect([drawn.get("appCard") ?? 0, built.mock.calls.length]).toEqual([0, 0]);
  fireEvent.click(v.getByLabelText("Paste link"));
  await calm();
  expect(v.getByText("Agents Studio")).toBeTruthy(); // closed again: the apps are back
}, 60000);

it("a search looks through the apps once the letters stop, not at each", async () => {
  await SYSTEM.find!.load?.();
  const v = render(<SysApp id="find" />);
  await calm();
  drawn.clear(); looked.mockClear();
  // The search's pause is held until the last letter is in: on a slow machine two letters can lie further apart than the pause, and then a search between them is right.
  const real = globalThis.setTimeout, held: (() => void)[] = [];
  const clock = vi.spyOn(globalThis, "setTimeout").mockImplementation(((f: () => void, ms?: number, ...x: []) => (ms === 150 ? held.push(f) : real(f, ms, ...x))) as never);
  try { await type(v.container.querySelector("input")!, "agents studio"); } finally { clock.mockRestore(); }
  expect(held.length).toBeGreaterThanOrEqual("agents studio".length); // every letter waited
  expect(looked.mock.calls.length).toBeLessThanOrEqual(1);
  held.forEach((f) => f());
  await calm();
  expect(v.getByText("Agents Studio")).toBeTruthy();
  expect(looked.mock.calls.length).toBeLessThanOrEqual(3);
}, 60000);

it("Enter right after the last letter: that letter writes nothing on the page Enter opened", async () => {
  await SYSTEM.find!.load?.();
  const { router } = await import("expo-router"), set = vi.mocked(router.setParams), push = vi.mocked(router.push), ops = SYSTEM.find!.ops!;
  set.mockClear(); push.mockClear();
  const waiting = ops.type!({ q: "agents stu" }, {});
  await ops.first!({}, {});
  await waiting;
  expect([push.mock.calls.length, set.mock.calls.length]).toEqual([1, 0]);
});
