// @no-shell
import { chromium, type Browser } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auditTree, dumpTree, type A11yTree } from "../scripts/lib/a11y-tree";

// Hermetic: a fixed HTML page in a headless browser, no server, no network.
const HTML = `<body style="margin:0;font:16px sans-serif">
<h1>Fixture</h1>
<button style="width:100px;height:50px">Save</button>
<button style="width:100px;height:50px">Save</button>
<button style="width:30px;height:30px" aria-label="Tiny">x</button>
<button style="width:100px;height:50px"><svg width="10" height="10"></svg></button>
<div role="button" aria-expanded="true" style="width:100px;height:50px">Fake</div>
<input type="checkbox" checked aria-label="Agree" style="width:48px;height:48px">
<button hidden>Hidden</button><div aria-hidden="true"><button>Skipped</button></div>
</body>`;
let browser: Browser, tree: A11yTree, again: A11yTree;
beforeAll(async () => {
  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.setContent(HTML);
  tree = await dumpTree(page); again = await dumpTree(page);
}, 60000);
afterAll(() => browser?.close());
const all = (n: A11yTree["root"]): A11yTree["root"][] => [n, ...(n.children ?? []).flatMap(all)];

describe("element tree dump", () => {
  it("has the v1 shape: roles, names, integer bounds, focusable, states", () => {
    expect(tree.v).toBe(1); expect(tree.viewport).toEqual({ w: 390, h: 844 });
    const nodes = all(tree.root);
    expect(nodes.find((n) => n.role === "heading")).toMatchObject({ name: "Fixture", text: "Fixture" });
    expect(nodes.find((n) => n.name === "Tiny")).toMatchObject({ role: "button", focusable: true, bounds: [expect.any(Number), expect.any(Number), 30, 30] });
    expect(nodes.find((n) => n.name === "Fake")).toMatchObject({ role: "button", focusable: false, expanded: true });
    expect(nodes.find((n) => n.name === "Agree")).toMatchObject({ role: "checkbox", checked: true });
    expect(nodes.some((n) => /Hidden|Skipped/.test(n.name))).toBe(false);
    for (const n of nodes) expect(n.bounds.every(Number.isInteger)).toBe(true);
  });
  it("is deterministic", () => { expect(JSON.stringify(again)).toBe(JSON.stringify(tree)); });
});

describe("auditTree flags", () => {
  const f = () => auditTree(tree);
  it("finds each problem once, in DOM order", () => {
    const by = (t: string) => f().filter((x) => x.type === t);
    expect(by("no-name")).toHaveLength(1);
    expect(by("duplicate-name").map((x) => x.name)).toEqual(["Save"]);
    expect(by("not-focusable").map((x) => x.name)).toEqual(["Fake"]);
    expect(by("small-target").map((x) => x.name)).toEqual(["Tiny"]);
  });
  it("a larger minimum flags more targets", () => { expect(auditTree(tree, 60).filter((x) => x.type === "small-target").length).toBeGreaterThan(f().filter((x) => x.type === "small-target").length); });
  it("is deterministic", () => { expect(auditTree(again)).toEqual(f()); });
});
