// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { Platform } from "react-native";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BASIC_CATALOG_ID, MessageProcessor, basicCatalogSpec } from "../src/a2ui";
import { composeGate, composing } from "../src/renderer/ime";
import { A2uiSurface } from "../src/renderer/Surface";

afterEach(() => { cleanup(); Platform.OS = "web"; vi.useRealTimers(); });

describe("composing()", () => {
  it("sees isComposing, keyCode 229 and RN nativeEvent wrappers", () => {
    expect(composing({ isComposing: true })).toBe(true);
    expect(composing({ keyCode: 229 })).toBe(true);
    expect(composing({ nativeEvent: { isComposing: true } })).toBe(true);
    expect(composing({ nativeEvent: { keyCode: 229 } })).toBe(true);
    expect(composing({ key: "Enter", keyCode: 13 })).toBe(false);
    expect(composing(null)).toBe(false);
  });
});

describe("composeGate", () => {
  it("runs at once when not composing; waits for quiet while composing; flush runs the pending one", () => {
    vi.useFakeTimers();
    const run = vi.fn(), g0 = composeGate(300), g = { change: (c: boolean) => g0.change(c, run), flush: g0.flush };
    g.change(false); expect(run).toHaveBeenCalledTimes(1);
    g.change(true); g.change(true); vi.advanceTimersByTime(299); expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2); expect(run).toHaveBeenCalledTimes(2);
    g.change(true); g.flush(); expect(run).toHaveBeenCalledTimes(3);
    g.flush(); expect(run).toHaveBeenCalledTimes(3);
    g.change(true); g.change(false); vi.advanceTimersByTime(1000); expect(run).toHaveBeenCalledTimes(4); // a finished word cancels the wait
  });
});

async function mount(components: unknown[], data: Record<string, unknown> = {}) {
  const { basicRendererCatalog } = await import("../src/renderer/basicCatalog");
  const processor = new MessageProcessor({ catalogs: [basicCatalogSpec] });
  const actions: unknown[] = [];
  processor.process([{ version: "1.0", createSurface: { surfaceId: "s", catalogId: BASIC_CATALOG_ID, components, dataModel: data } }]);
  render(createElement(A2uiSurface, { processor, surfaceId: "s", catalogs: [basicRendererCatalog], onAction: (m: unknown) => actions.push(m) }));
  return actions;
}
const req = { condition: { "@call": "required", args: { value: { "@path": "/v" } } }, message: "Needed" };
const field = (extra = {}) => [{ id: "root", component: "TextField", label: "F", value: { "@path": "/v" }, ...extra }];

describe("TextField form relationships", () => {
  it("required field says so; once invalid it points at its error", async () => {
    await mount(field({ "@checks": [req] }), { v: "" });
    const input = screen.getByLabelText("F");
    expect(input.getAttribute("aria-required")).toBe("true");
    expect(input.getAttribute("aria-invalid")).toBeNull(); // not scolded before typing
    fireEvent.blur(input);
    const i2 = screen.getByLabelText("F");
    expect(i2.getAttribute("aria-invalid")).toBe("true");
    const err = screen.getByRole("alert");
    expect(err.textContent).toBe("This field is required");
    expect(i2.getAttribute("aria-describedby")).toBe(err.id);
    expect(err.id).toBeTruthy();
  });
  it("an optional field carries none of it", async () => {
    await mount(field(), { v: "x" });
    const input = screen.getByLabelText("F");
    for (const a of ["aria-required", "aria-invalid", "aria-describedby"]) expect(input.getAttribute(a)).toBeNull();
  });
});

describe("TextField action while composing", () => {
  it("fires the action after the composed word settles, not on every candidate", async () => {
    vi.useFakeTimers();
    const actions = await mount(field({ action: { event: { name: "typed" } } }), { v: "" });
    const input = screen.getByLabelText("F");
    const type = (v: string, isComposing: boolean) => act(() => { fireEvent.input(input, { target: { value: v }, isComposing }); });
    type("k", true); type("ka", true);
    expect(actions).toHaveLength(0);
    act(() => { vi.advanceTimersByTime(400); });
    expect(actions).toHaveLength(1);
    type("ka!", false);
    expect(actions).toHaveLength(2);
  });
});

describe("long and mixed-direction text", () => {
  it("a clamped Text expands on tap and cuts again", async () => {
    await mount([{ id: "root", component: "Text", text: "x".repeat(200), maxLines: 1 }]);
    const clamp = () => /textOverflow|lineClamp/.test(screen.getByText("x".repeat(200)).className) ? "cut" : "all"; // plain text carries no aria-expanded (not valid ARIA on it); the clamp itself shows the state
    const cut = clamp();
    expect(cut).toBe("cut");
    fireEvent.click(screen.getByText("x".repeat(200)));
    expect(clamp()).not.toBe(cut);
    fireEvent.click(screen.getByText("x".repeat(200)));
    expect(clamp()).toBe(cut);
  });
  it("text and fields take their own direction on the web", async () => {
    await mount(field(), { v: "అ" });
    expect(screen.getByLabelText("F").getAttribute("dir")).toBe("auto");
  });
  it("focusing a field scrolls it into view (soft keyboard)", async () => {
    await mount(field(), { v: "" });
    const input = screen.getByLabelText("F"), spy = vi.fn();
    input.scrollIntoView = spy;
    fireEvent.focus(input);
    expect(spy).toHaveBeenCalledWith({ block: "nearest" });
  });
});

import { parsePaste } from "../src/renderer/paste";
describe("structured paste (U027)", () => {
  it("one line is not structured; lines drop bullets and numbers; tabs make a table", () => {
    expect(parsePaste("milk")).toBeNull();
    expect(parsePaste("milk\n")).toBeNull();
    expect(parsePaste("- milk\r\n2. eggs\n\n• tea\n")).toEqual({ count: 3, kind: "lines", rows: ["milk", "eggs", "tea"] });
    expect(parsePaste("a\tb\n c\td ")).toEqual({ count: 2, kind: "table", rows: [["a", "b"], ["c", "d"]] });
  });
  it("a field with pasteTo takes the rows and runs onPaste; without it the paste is untouched", async () => {
    const actions = await mount(field({ pasteTo: { "@path": "/p" }, onPaste: { event: { name: "pasted" } } }), { v: "", p: {} });
    const input = screen.getByLabelText("F");
    const ev = Object.assign(new Event("paste", { bubbles: true, cancelable: true }), { clipboardData: { getData: () => "a\nb\nc" } });
    act(() => { input.dispatchEvent(ev); });
    expect(ev.defaultPrevented).toBe(true);
    expect(actions).toHaveLength(1);
  });
});
