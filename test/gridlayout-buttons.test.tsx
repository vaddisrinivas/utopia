// @vitest-environment jsdom
import { act, fireEvent, render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

class RO { constructor(private cb: (e: unknown[]) => void) {} observe(t: Element) { this.cb([{ target: t, contentRect: { width: 400, height: 800, x: 0, y: 0 }, borderBoxSize: [{ inlineSize: 400, blockSize: 800 }] }]); } unobserve() {} disconnect() {} }
(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = RO;
Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get: () => 400 });
Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, get: () => 200 });
// the renderer reads the size mocks above when it loads, so it is imported after them
const { AppView } = await import("@utopia/core/AppView");
const { parsePackage } = await import("@utopia/runtime/package");
const { AppRuntime } = await import("@utopia/runtime/runtime");
const base = JSON.parse(readFileSync("apps/workspace-simple.utopia.json", "utf8")); // a valid app; its first screen is swapped for a one-cell grid of buttons
base.messages = [{ version: "1.0", createSurface: { surfaceId: "home", catalogId: "https://utopia.dev/catalog/v1", dataModel: { tasks: [{ id: "a", title: "Go" }] }, components: [
  { id: "root", component: "Column", children: ["g"] },
  { id: "g", component: "GridLayout", items: { "@path": "/tasks" }, template: "b", edit: false },
  { id: "bt", component: "Text", text: { "@path": "title" } },
  { id: "b", component: "Button", child: "bt", action: { event: { name: "hit" } } },
] } }];
base.utopia.actions = { hit: [{ op: "merge", path: "/tasks", id: "a", with: { title: "Hit" } }] };
const app = parsePackage(base);

// A Button inside a GridLayout cell fires outside edit mode (was broken at gridlayout.tsx:23, fixed in core).
it("a button in a GridLayout cell runs its action", async () => {
  const rt = new AppRuntime(app, undefined, { toast: () => undefined, native: (async () => undefined) as never });
  const { container } = render(<AppView runtime={rt} />);
  await act(() => new Promise((r) => setTimeout(r, 50))); // the cell size arrives after the first paint
  const b = container.querySelector('[role="button"]')!;
  expect(b.closest('[aria-disabled="true"], [disabled]'), "no disabled ancestor around the button").toBeNull(); // the old cell shell disabled the whole subtree in a real browser
  await act(async () => void fireEvent.click(b));
  expect((rt.data as { tasks: { title: string }[] }).tasks[0].title).toBe("Hit");
});

// Edit mode: the select cell wraps the cell's own buttons; a button inside a button is invalid HTML (validateDOMNesting on shell:debug/design/eval, ar-sports).
it("edit-mode cell does not nest a button inside a button", async () => {
  const editApp = parsePackage(JSON.parse(JSON.stringify(base).replace('"edit":false', '"edit":true')));
  const errs: string[] = [], orig = console.error;
  console.error = (...a: unknown[]) => void errs.push(a.map(String).join(" "));
  try {
    const rt = new AppRuntime(editApp, undefined, { toast: () => undefined, native: (async () => undefined) as never });
    const { container } = render(<AppView runtime={rt} />);
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(container.querySelector('button button, [role="button"] [role="button"], button [role="button"], [role="button"] button')).toBeNull();
    expect(errs.filter((e) => /validateDOMNesting|cannot contain a nested|descendant of <button>/.test(e))).toEqual([]);
  } finally { console.error = orig; }
});

it("the cells are there in the first draw, before anything reports a size", () => {
  const { container } = render(<AppView runtime={new AppRuntime(app, undefined, { toast: () => undefined, native: (async () => undefined) as never })} />);
  expect(container.querySelector('[role="button"]')).not.toBeNull();
});
