// @vitest-environment jsdom
// The phone's own text size, up to 3.1 times: on Home a label lay over the app's name in every tile, at the largest sizes the tiles ran into each other, the bottom bar read "H... S... I...", and a title broke inside a word.
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const phone = vi.hoisted(() => ({ fontScale: 1, texts: [] as { text: string; max?: number }[] }));
vi.mock("react-native", async (orig) => {
  const real = await orig<typeof import("react-native")>(), { createElement } = await import("react");
  const words = (c: unknown): string => (Array.isArray(c) ? c.map(words).join("") : typeof c === "string" || typeof c === "number" ? String(c) : "");
  const Text = ({ maxFontSizeMultiplier: max, ...p }: { maxFontSizeMultiplier?: number; children?: unknown }) => { phone.texts.push({ text: words(p.children), max }); return createElement(real.Text, p as never); };
  return { ...real, Text, useWindowDimensions: () => ({ width: 400, height: 800, scale: 1, fontScale: phone.fontScale }) };
});
vi.mock("react-native-markdown-display", () => ({ // the library's own reader needs a phone: this calls the rule as it does, with what the words lie in
  MarkdownIt: () => ({}),
  default: (p: { children: string; rules: { textgroup: (n: object, kids: string, up: object[], s: object) => never } }) => p.rules.textgroup({ key: "k" }, p.children, [{ type: p.children.startsWith("#") ? "heading1" : "paragraph" }, { type: "body" }], {}),
}));
class RO { constructor(private cb: (e: unknown[]) => void) {} observe(t: Element) { this.cb([{ target: t, contentRect: { width: 400, height: 800, x: 0, y: 0 }, borderBoxSize: [{ inlineSize: 400, blockSize: 800 }] }]); } unobserve() {} disconnect() {} }
(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = RO;
Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get: () => 400 });
Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, get: () => 200 });
const { AppView } = await import("@utopia/core/AppView"), { AppRuntime } = await import("@utopia/runtime/runtime"), { parseV1 } = await import("./support/v1"), { CATALOG_ID } = await import("@utopia/runtime/package");
await import("../src/shell/host");
const show = (components: object[], dataModel: object = {}) => render(<AppView runtime={new AppRuntime(parseV1({ name: "T", description: "t", utopia: { v: 1, id: "t" }, messages: [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: CATALOG_ID, dataModel, components } }] }), undefined, { save: () => undefined, toast: () => undefined })} />);
afterEach(() => { cleanup(); phone.texts.length = 0; phone.fontScale = 1; });

const cells = (scale: number) => {
  phone.fontScale = scale;
  const { container } = show([{ id: "root", component: "GridLayout", items: { "@path": "/w" }, template: "t" }, { id: "t", component: "Text", text: { "@path": "id" } }], { w: [{ id: "one", cols: 2, rows: 1 }, { id: "two", cols: 2, rows: 1 }] });
  const at = ["one", "two"].map((id) => { let e: HTMLElement | null = [...container.querySelectorAll<HTMLElement>("div")].filter((d) => d.textContent === id).pop()!; while (e && !(e.style.width && e.style.height && e.style.left)) e = e.parentElement; return { left: parseFloat(e!.style.left), width: parseFloat(e!.style.width), height: parseFloat(e!.style.height) }; });
  cleanup();
  return at;
};
it("a tile on Home grows with its words, and at the accessibility sizes it has the whole width", () => {
  const [usual, , large, , huge, below] = [cells(1), cells(1.35), cells(3.1)].flat();
  expect(large.height).toBeGreaterThanOrEqual(usual.height * 1.34);
  expect(large.width).toBe(usual.width);
  expect(huge.width).toBeGreaterThan(usual.width * 1.9);
  expect(below.left).toBe(huge.left); // under it, not beside it
});
it("titles, one-line labels and fitted figures stop growing before they break; text to read grows all the way", async () => {
  show([{ id: "root", component: "Column", children: ["h", "tab", "n", "body"] }, { id: "h", component: "Text", variant: "h2", text: "Today" }, { id: "tab", component: "Text", variant: "caption", maxLines: 1, text: "Settings" }, { id: "n", component: "Stat", label: "Due", value: 1234 }, { id: "body", component: "Text", text: "Read me" }]);
  const max = (t: string) => phone.texts.filter((x) => x.text === t).map((x) => x.max).find((x) => x !== undefined);
  expect([max("Today"), max("Settings"), max("1234"), max("Read me")]).toEqual([1.6, 1.4, 1, undefined]);
  phone.texts.length = 0;
  show([{ id: "root", component: "Text", text: "# Tomorrow" }]); // a title in Markdown, whose reader loads by itself
  await waitFor(() => expect(phone.texts.some((x) => x.text === "# Tomorrow" && x.max === 1.6)).toBe(true));
});
it("a label opened with a tap is there to be read: it grows all the way", () => {
  const v = show([{ id: "root", component: "Text", variant: "caption", maxLines: 1, text: "A long label" }]);
  phone.texts.length = 0;
  fireEvent.click(v.getByText("A long label"));
  expect(phone.texts.filter((x) => x.text === "A long label").map((x) => x.max)).toEqual([undefined]);
});
