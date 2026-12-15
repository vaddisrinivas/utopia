// @vitest-environment jsdom
// field-suggest: a TextField with `suggest` is an ARIA combobox over a listbox of the values already used.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AppView } from "../src/renderer/AppView";
import { suggestions } from "../packages/blocks/suggest";
import { CATALOG_ID } from "../packages/runtime/package";
import { checkV1 as check, parseV1 as parsePackage } from "./support/v1";
import { AppRuntime } from "../packages/runtime/runtime";

afterEach(cleanup);
const ROWS = [{ id: "1", payee: "Costco" }, { id: "2", payee: "Corner Cafe" }, { id: "3", payee: "costco" }, { id: "4", payee: "Whole Foods" }, { id: "5", payee: "Chipotle", tags: ["lunch", "food"] }];
const show = (extra: Record<string, unknown> = { suggest: { "@path": "/rows" }, suggestKey: "payee" }) => {
  const pkg = parsePackage({
    name: "T", description: "t", utopia: { v: 1, id: "t", actions: { typed: [{ set: "/ui/ran", to: "yes" }] } },
    messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel: { rows: ROWS, ui: { q: "", ran: "" } }, components: [
      { id: "root", component: "Column", children: ["f"] },
      { id: "f", component: "TextField", label: "Payee", value: { "@path": "/ui/q" }, action: { event: { name: "typed" } }, ...extra },
    ] } }],
  });
  expect(check(pkg)).toEqual([]);
  const rt = new AppRuntime(pkg, undefined, { save: () => undefined, native: async () => undefined });
  render(<AppView runtime={rt} />);
  return rt;
};
const box = () => screen.getByRole("combobox");
const type = (v: string) => { fireEvent.focus(box()); fireEvent.change(box(), { target: { value: v } }); };

describe("suggestions()", () => {
  it("ranks starts before contains, then by use, and counts a name once", () => {
    expect(suggestions(ROWS, "payee", "co")).toEqual(["Costco", "Corner Cafe"]);
    expect(suggestions(ROWS, "payee", "ca")).toEqual(["Corner Cafe"]); // contains only
  });
  it("reads strings, tags in arrays, ignores accents and case, and offers nothing for a full match or an empty box", () => {
    expect(suggestions(["Café", "cafeteria"], undefined, "CAFE")).toEqual(["Café", "cafeteria"]);
    expect(suggestions(ROWS, "tags", "l")).toEqual(["lunch"]);
    expect(suggestions(ROWS, "payee", "")).toEqual([]);
    expect(suggestions(["Whole Foods"], undefined, "Whole Foods")).toEqual([]);
    expect(suggestions(ROWS, "payee", "c", 2)).toHaveLength(2);
  });
});

describe("TextField suggest", () => {
  it("is a combobox that shows a listbox of matches as you type", () => {
    show();
    expect(box().getAttribute("aria-expanded")).toBe("false");
    type("co");
    expect(box().getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("listbox")).toBeTruthy();
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Costco", "Corner Cafe"]);
    expect(box().getAttribute("aria-controls")).toBe(screen.getByRole("listbox").id);
  });
  it("takes an option by tap, writes the field and runs its action", () => {
    const rt = show();
    type("wh");
    fireEvent.click(screen.getByRole("option", { name: "Whole Foods" }));
    expect((box() as HTMLInputElement).value).toBe("Whole Foods");
    expect(rt.read("/ui/q")).toBe("Whole Foods");
    expect(rt.read("/ui/ran")).toBe("yes");
    expect(screen.queryByRole("listbox")).toBeNull();
  });
  it("moves with the arrows, takes with Enter, closes with Escape", () => {
    const rt = show();
    type("co");
    fireEvent.keyDown(box(), { key: "ArrowDown" });
    fireEvent.keyDown(box(), { key: "ArrowDown" });
    expect(box().getAttribute("aria-activedescendant")).toBe(screen.getAllByRole("option")[1].id);
    expect(screen.getAllByRole("option")[1].getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(rt.read("/ui/q")).toBe("Corner Cafe");
    type("co");
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
    act(() => undefined);
  });
  it("is an ordinary field without `suggest`", () => {
    show({});
    expect(screen.queryByRole("combobox")).toBeNull();
  });
});
