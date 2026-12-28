// @vitest-environment jsdom
// Every branch of Row and Column: header buttons, tiles, the empty list, a title with notes, stacking, columns, chips, wrapping and buttons.
import { createElement, type ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { btn, mount, txt, type Part } from "./mountSurface";
import { Hoist } from "@utopia/core/chrome";

const row = (children: unknown, more: Part = {}): Part => ({ id: "root", component: "Row", children, ...more });
const col = (children: unknown, more: Part = {}): Part => ({ id: "root", component: "Column", children, ...more });
const stat = (id: string, value: string): Part => ({ id, component: "Stat", label: id, value });
const badge = (id: string): Part => ({ id, component: "Badge", text: id });
const two = [txt("a", "A"), txt("b", "B")];
const buttons = (more: Part = {}) => [...btn("a", "A", more), ...btn("b", "B", more), ...btn("c", "C", more)];
const hoisted = (el: ReactNode) => createElement(Hoist.Provider, { value: true }, el);
/** The drawn box: the smallest element holding both of the first two words, with the styles that tell the branches apart. */
const box = async (parts: Part[], name: string, o: { width?: number } = {}) => {
  const m = await mount(parts, {}, { ...o, name });
  const leaves = [...m.view.container.querySelectorAll<HTMLElement>("div")].filter((d) => d.childElementCount === 0 && d.textContent);
  let el = leaves[0];
  while (!el.contains(leaves[1])) el = el.parentElement!;
  const s = getComputedStyle(el);
  return { dir: s.flexDirection, wrap: s.flexWrap, justify: s.justifyContent, align: s.alignItems, gap: s.gap || s.rowGap, width: s.width };
};

describe("a row or column of children", () => {
  it("lays a row across and a column down, as `justify` and `align` say", async () => {
    expect(await box([row(["a", "b"]), ...two], "row")).toMatchObject({ dir: "row", align: "center", justify: "flex-start" });
    expect(await box([col(["a", "b"]), ...two], "column")).toMatchObject({ dir: "column", align: "stretch" });
    expect(await box([row(["a", "b"], { justify: "end", align: "end" }), ...two], "ends")).toMatchObject({ justify: "flex-end", align: "flex-end" });
  });
  it("stacks a row on a phone when told to, a `start` then meaning nothing", async () => {
    const parts = [row(["a", "b"], { stackBelow: "medium", align: "start" }), ...two];
    expect(await box(parts, "stacked", { width: 390 })).toMatchObject({ dir: "column", align: "stretch" });
    expect(await box(parts, "unstacked")).toMatchObject({ dir: "row", align: "flex-start" });
  });
  it("sets columns, weights and the pill", async () => {
    expect((await box([row(["a", "b"], { columns: { compact: 1, expanded: 2 } }), ...two], "cols")).wrap).toBe("wrap");
    expect((await box([row(["a", "b"]), txt("a", "A", { weight: 1 }), txt("b", "B")], "weighted")).width).toBe("100%");
    await box([row(["a", "b"], { shape: "pill" }), ...two], "pill");
  });
  it("pulls a `tile` column back over its button's padding, and lets a `fill` column take the height it is given", async () => {
    const style = async (more: Part) => {
      const m = await mount([col(["a", "b"], more), ...two], {}, { name: Object.keys(more)[0] });
      let el = m.view.getByText("A");
      while (!el.contains(m.view.getByText("B"))) el = el.parentElement!;
      const s = getComputedStyle(el);
      return { left: s.marginLeft, self: s.alignSelf, gap: s.rowGap || s.gap, grow: s.flexGrow };
    };
    expect(await style({ tile: true })).toEqual({ left: "-16px", self: "flex-start", gap: "12px", grow: "0" });
    expect(await style({ fill: true })).toEqual({ left: "0px", self: "auto", gap: "normal", grow: "1" });
  });
  it("keeps a title and its captions close", async () => {
    const close = await box([col(["a", "b"]), txt("a", "A"), txt("b", "B", { variant: "caption" })], "pair");
    expect(close.gap).not.toBe((await box([col(["a", "b"]), ...two], "no-pair")).gap);
  });
});
describe("a row that wraps", () => {
  it("wraps when told, for badges, and beside a number field", async () => {
    expect((await box([row(["a", "b"], { wrap: true }), ...two], "wrap")).wrap).toBe("wrap");
    expect((await box([row(["a", "b"]), badge("a"), badge("b")], "badges")).wrap).toBe("wrap");
    const field = [row(["a", "f"]), txt("a", "A"), { id: "f", component: "TextField", label: "N", variant: "number", value: { "@path": "/n" } }];
    expect((await box(field, "number-field")).wrap).toBe("wrap");
    expect((await box([row(["a", "b"]), ...two], "no-wrap")).wrap).not.toBe("wrap");
  });
  it("wraps buttons, sitting a set of three or more together from the left", async () => {
    const m = await mount([row(["a", "b", "c"], { justify: "spaceBetween" }), ...buttons()], {}, { name: "chips" });
    const chips = getComputedStyle(m.view.getAllByRole("button")[0].parentElement!);
    expect([chips.flexWrap, chips.justifyContent]).toEqual(["wrap", "flex-start"]);
    const tabs = await mount([row(["a", "b"]), ...btn("a", "A", { variant: "borderless", weight: 1 }), ...btn("b", "B", { variant: "borderless" })], {}, { name: "tabs" });
    expect(getComputedStyle(tabs.view.getAllByRole("button")[0].parentElement!).flexWrap).not.toBe("wrap");
  });
});
describe("a row that draws something else", () => {
  it("makes tiles of stats, nothing when all read zero", async () => {
    expect((await mount([row(["x", "y"]), stat("x", "4"), stat("y", "0")], {}, { name: "tiles" })).view.container.textContent).toContain("4");
    expect((await mount([row(["x", "y"]), stat("x", "0"), stat("y", "0")], {}, { name: "tiles-zero" })).view.container.textContent).toBe("");
  });
  it("takes no room for an empty list's placeholder", async () => {
    const m = await mount([row({ componentId: "a", path: "/none" }), txt("a", "A")], { none: [] }, { name: "placeholder" });
    expect(m.view.container.textContent).toBe("");
  });
  it("hands its buttons to the header bar on an app screen", async () => {
    const head = [row(["t", "a"]), txt("t", "Utopia", { variant: "h1" }), ...btn("a", "Add", { variant: "primary" })];
    await mount(head, {}, { name: "head", wrap: hoisted });
    await mount(head, {}, { name: "head-unhoisted" });
  });
});
