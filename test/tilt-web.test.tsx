// @vitest-environment jsdom
// Card depth in a browser loads late: only for a card that has it, once, and without building the card anew.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AccessibilityInfo, TextInput, View } from "react-native";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mount, txt } from "./mountSurface";

let loads = 0, fails = false, arrive: () => void = () => undefined;
/** The late part, arriving when the test says so. */
const late = () => vi.doMock("@utopia/kit/components/TiltLean", async (orig) => {
  loads++;
  await new Promise<void>((f) => { arrive = f; });
  if (fails) throw new Error("offline");
  return orig<object>();
});
// Reanimated without its clock: a value lands at once and tells who follows it.
const follow = new Set<() => void>();
vi.doMock("react-native-reanimated", async (orig) => {
  const { useEffect, useState } = await import("react"), real = await orig<{ default: object }>();
  return {
    ...real, default: { ...real.default, View },
    useSharedValue: (v: number) => useState(() => { let now = v; return { get: () => now, set: (n: number) => { now = n; follow.forEach((f) => f()); } }; })[0],
    useAnimatedReaction: (read: () => number[], then: (v: number[]) => void) => useEffect(() => { const f = () => then(read()); follow.add(f); f(); return () => void follow.delete(f); }),
  };
});
let reduce: (on: boolean) => void = () => undefined, Depth: typeof import("@utopia/kit/components/Tilt.web").Depth;
const settle = () => act(() => new Promise<void>((f) => setTimeout(f, 30)));
const land = async () => { await vi.waitFor(() => expect(loads).toBe(1)); arrive(); await settle(); };
beforeEach(async () => {
  loads = 0; fails = false; vi.resetModules(); late();
  Object.assign(globalThis, { matchMedia: () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }) });
  vi.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(false);
  vi.spyOn(AccessibilityInfo, "addEventListener").mockImplementation(((_: string, f: (on: boolean) => void) => ((reduce = f), { remove: () => undefined })) as never);
  for (const [k, v] of [["offsetWidth", 200], ["offsetHeight", 100]] as const) vi.spyOn(HTMLElement.prototype, k, "get").mockReturnValue(v);
  ({ Depth } = await import("@utopia/kit/components/Tilt.web"));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
const Field = () => <View testID="card"><TextInput aria-label="Name" /></View>;
const box = () => screen.getByTestId("card").parentElement!;
/** Types half a name and scrolls; the answer says whether all of it is still there. */
const typing = () => {
  const field = screen.getByLabelText<HTMLInputElement>("Name"), page = screen.getByTestId("card");
  field.value = "half a na"; field.focus(); page.scrollTop = 40;
  return () => [screen.getByLabelText("Name") === field, field.value, document.activeElement === field, screen.getByTestId("card") === page, page.scrollTop];
};
const KEPT = [true, "half a na", true, true, 40];

it("a card without depth loads nothing; with depth, two cards load it once", async () => {
  const card = (depth: boolean) => [{ id: "root", component: "Column", children: ["c", "d"] }, { id: "c", component: "Card", child: "t", depth }, { id: "d", component: "Card", child: "t", depth }, txt("t", "Hi")] as never;
  await mount(card(false), {}, { name: "flat" }); await settle();
  expect(loads).toBe(0);
  cleanup();
  await mount(card(true), {}, { name: "deep" }); await land();
  expect(loads).toBe(1);
});
it("what is typed, its focus and the scroll stay when the tilt arrives, and when reduced motion comes and goes", async () => {
  render(<Depth><Field /></Depth>);
  const kept = typing();
  await land();
  expect(kept()).toEqual(KEPT);
  expect(box().style.transform).toContain("rotateX(0deg)");
  for (const on of [true, false]) { act(() => reduce(on)); await settle(); expect(kept()).toEqual(KEPT); }
});
it("tips toward the pointer, at most 6 degrees, and lies level once it leaves or motion is reduced", async () => {
  render(<Depth><Field /></Depth>); await land();
  const el = box();
  vi.spyOn(el, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0 } as DOMRect);
  fireEvent.pointerMove(el, { clientX: 200, clientY: 0 });
  expect(el.style.transform).toBe("perspective(900px) rotateX(6deg) rotateY(6deg)");
  fireEvent.pointerLeave(el);
  expect(el.style.transform).toBe("perspective(900px) rotateX(0deg) rotateY(0deg)");
  fireEvent.pointerMove(el, { clientX: 200, clientY: 0 });
  const moving = [...follow]; // a spring under way: its next step comes after the switch
  act(() => reduce(true));
  moving.forEach((step) => step());
  fireEvent.pointerMove(el, { clientX: 200, clientY: 0 });
  expect(el.style.transform).toBe("");
  act(() => reduce(false)); await settle();
  fireEvent.pointerMove(el, { clientX: 200, clientY: 0 });
  expect(el.style.transform).toBe("perspective(900px) rotateX(6deg) rotateY(6deg)");
});
it.each([false, true])("a weighted card keeps its share of the row with depth (reduced motion %s)", async (still) => {
  vi.mocked(AccessibilityInfo.isReduceMotionEnabled).mockResolvedValue(still);
  const share = async (depth: boolean) => {
    const row = [{ id: "root", component: "Row", children: ["c", "t2"] }, { id: "c", component: "Card", child: "t", weight: 2, depth }, txt("t", "Hi"), txt("t2", "Beside", { weight: 1 })] as never;
    const { view } = await mount(row, {}, { name: "row" });
    if (depth && !still) await land(); else await settle();
    const { flex, minWidth } = (view.container.firstElementChild!.firstElementChild as HTMLElement).style;
    return { flex, minWidth };
  };
  const flat = await share(false);
  expect(flat.flex).toMatch(/^2/);
  expect(await share(true)).toEqual(flat);
});
it("a phone's box takes the card's share too", async () => {
  const phone = "../packages/kit/components/Tilt.tsx", { Depth: Phone } = (await import(/* @vite-ignore */ phone)) as { Depth: typeof Depth };
  render(<Phone style={{ flex: 2 }}><Field /></Phone>);
  expect(box().style.flex).toMatch(/^2/);
});
it("when it can't load, the card stays as it is, flat, and it is not asked for again", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  fails = true;
  const { rerender } = render(<Depth><Field /></Depth>), kept = typing();
  await land();
  for (let i = 0; i < 3; i++) { rerender(<Depth><Field /></Depth>); await settle(); }
  expect([kept(), box().style.transform, loads]).toEqual([KEPT, "", 1]);
});
