// @no-shell
// The phone controller in a real browser, upright and held sideways, with an iPhone's camera and home line around it: every button can be seen whole.
import { build } from "esbuild";
import { chromium, type Browser } from "playwright";
import { afterAll, beforeAll, expect, it } from "vitest";

const stand = { live: "export const httpMail = () => ({}), join = async (o) => (globalThis.say = o.on, { send() {}, close() {} });", hr: "export const NO_STRAP = '', strapSupported = () => true, connectStrap = async () => () => {};", word: "export const w = (s) => s;" };
let browser: Browser, js = "";
beforeAll(async () => {
  const out = await build({
    stdin: { contents: 'import { createElement } from "react"; import { createRoot } from "react-dom/client"; import C from "./src/games/Controller.dom"; createRoot(document.getElementById("root")).render(createElement(C, { code: "ABCDEFGH", relay: "" }));', resolveDir: process.cwd() },
    bundle: true, write: false, format: "iife", jsx: "automatic", logLevel: "silent", define: { "process.env.NODE_ENV": '"production"', __DEV__: "false" },
    plugins: [{ name: "stand-ins", setup(b) {
      b.onResolve({ filter: /^@utopia\/sync\/live$|^\.\/hr$|strings\/word$/ }, (a) => ({ path: a.path.split("/").at(-1), namespace: "stand" }));
      b.onLoad({ filter: /.*/, namespace: "stand" }, (a) => ({ contents: stand[a.path as "hr"] }));
    } }],
  });
  js = out.outputFiles[0].text.replaceAll("env(safe-area-inset-", "var(--"); // a desktop browser has no camera to keep clear of
  browser = await chromium.launch();
}, 60_000);
afterAll(() => browser?.close());

const SIDEWAYS = { width: 844, height: 390, top: 0, side: 47, bottom: 21 }, UPRIGHT = { width: 390, height: 844, top: 47, side: 0, bottom: 34 };
const PAD = { title: "Pilot", dpad: true, buttons: ["a", "b", "c"].map((id) => ({ id, label: id })) }, ALL = { ...PAD, buttons: ["a", "b", "c", "d", "e", "f"].map((id) => ({ id, label: id })), tap: true, tilt: true, motion: true, hr: true };
const show = async (p: typeof SIDEWAYS, layout: object) => {
  const page = await browser.newPage({ viewport: { width: p.width, height: p.height } });
  await page.setContent(`<!doctype html><style>:root{--top:${p.top}px;--right:${p.side}px;--left:${p.side}px;--bottom:${p.bottom}px}body{margin:0}</style><div id="root"></div>`);
  await page.addScriptTag({ content: `globalThis.RTCPeerConnection ??= class {};${js}` });
  await page.getByRole("button", { name: "Join" }).click();
  await page.waitForFunction("globalThis.say");
  await page.evaluate((l) => { const { say } = globalThis as unknown as { say: (e: object) => void }; say({ e: "open" }); say({ e: "layout", layout: l }); say({ e: "tell", d: "Your turn" }); }, layout);
  await page.getByText("Your turn").waitFor();
  return page;
};
const boxes = "[...document.querySelectorAll('button')].map((b) => { const r = b.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height }; })";
it.each([["sideways", SIDEWAYS], ["upright", UPRIGHT]] as const)("a pad with buttons fits a phone held %s, clear of the camera and the home line", async (_n, p) => {
  const page = await show(p, PAD), all = await page.evaluate(boxes) as { top: number; bottom: number; left: number; right: number; height: number }[];
  expect(all).toHaveLength(8);
  const edge = { top: Math.min(...all.map((b) => b.top)), bottom: Math.max(...all.map((b) => b.bottom)), left: Math.min(...all.map((b) => b.left)), right: Math.max(...all.map((b) => b.right)), height: Math.min(...all.map((b) => b.height)) };
  expect(edge.bottom).toBeLessThanOrEqual(p.height - p.bottom);
  expect(edge.right).toBeLessThanOrEqual(p.width - p.side);
  expect(edge.top).toBeGreaterThanOrEqual(p.top);
  expect(edge.left).toBeGreaterThanOrEqual(p.side);
  expect(edge.height).toBeGreaterThanOrEqual(44);
  await page.close();
});
it("with everything a game may ask for, the page moves so that the last button can be reached", async () => {
  const page = await show(SIDEWAYS, ALL), last = page.getByRole("button", { name: "Connect a heart-rate strap" });
  await page.locator("main").evaluate((m) => { m.scrollTop = m.scrollHeight; });
  const r = (await last.boundingBox())!;
  expect(r.y).toBeGreaterThanOrEqual(0);
  expect(r.y + r.height).toBeLessThanOrEqual(SIDEWAYS.height - SIDEWAYS.bottom);
  // a thumb that lands in the pad's empty middle must not move the page: the browser asks everything from the touched element up to the one that scrolls
  const up = (await page.getByRole("button", { name: "▲" }).boundingBox())!, left = (await page.getByRole("button", { name: "◀" }).boundingBox())!;
  const touch = await page.evaluate(([x, y]) => { const all: string[] = []; for (let e = document.elementFromPoint(x, y); e && e.tagName !== "MAIN"; e = e.parentElement) all.push(`${e.tagName} ${getComputedStyle(e).touchAction}`); return all; }, [up.x + up.width / 2, left.y + left.height / 2]);
  expect(touch.join()).not.toContain("BUTTON");
  expect(touch.join()).toContain("DIV none");
  await page.close();
});
