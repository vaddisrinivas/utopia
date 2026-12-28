// What the browser suites share: the app and relay addresses, `person` (a browser context of its own, one person), soft checks, and a few page helpers.
// Each separate context is a separate person with its own storage. A check an engine can't do is test.skip with the reason, never silent.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createServer, type RequestListener } from "node:http";
import { keptFiles } from "../../scripts/lib/catalog";
import { VIEWPORTS, type WebColumn } from "../journeys/journey";
import { expect, test as base, type BrowserContext, type BrowserContextOptions, type Page } from "@playwright/test";

export const url = process.env.E2E_URL ?? "http://localhost:8094";
export const relay = process.env.E2E_RELAY ?? "http://localhost:8787";
export const debugUrl = process.env.E2E_DEBUG_URL ?? "http://localhost:8095";
export { expect };

/** Page errors a person's browser raised and that the test did not expect (a console error counts only in a `person` made with `console: true`). */
const BENIGN = /ERR_INTERNET_DISCONNECTED|Loading module .* failed|status of 409/; // an offline check can't load code not yet loaded (no service worker here); the relay's 409 is the sync's retry, by design

/** A soft check: the test goes on after a failure, so one run shows every broken check. */
export const check = (name: string, pass: boolean, note = "") => expect.soft(pass, pass || !note ? name : `${name}: ${note}`).toBe(true);
/** A step that may throw (a missing button, a timeout): that is one failed check, not the end of the test. */
export const step = async (name: string, f: () => Promise<unknown>) => {
  try { await f(); return true; } catch (e) { check(name, false, (e as Error).message.split("\n").slice(0, 4).join(" ")); return false; }
};

type Person = BrowserContextOptions & {
  label?: string;
  /** Keep the first-run intro (it floats over the home screen otherwise). */
  intro?: boolean;
  /** Keep Safari's "data may be deleted" note (it floats over the home box otherwise). */
  keepNote?: boolean;
  /** Record copied text in `window.__clip` (the clipboard API is permission-gated and differs per engine), and make "Share link" copy instead of opening the system sheet. */
  clip?: boolean;
  /** A console error counts as a page error. */
  console?: boolean;
  /** A script run in every page before the app's own. */
  init?: string;
};

export const test = base.extend<{
  /** The matrix column this run stands for (web-phone, web-tablet, web-desktop): sets every person's viewport. Set per project in playwright.config.ts. */
  device: WebColumn;
  /** Page errors of every person made here; the test fails when there are any left at its end. */
  errors: string[];
  person: (o?: Person) => Promise<{ ctx: BrowserContext; page: Page }>;
}>({
  device: ["web-desktop", { option: true }],
  // eslint-disable-next-line no-empty-pattern
  errors: [async ({}, provide) => { const e: string[] = []; await provide(e); expect.soft(e.filter((x) => !BENIGN.test(x)), "no page errors").toEqual([]); }, { auto: true }],
  person: async ({ browser, errors, device }, provide) => {
    const made: BrowserContext[] = [];
    await provide(async ({ label = "person", intro = true, keepNote = false, clip = false, console: watch = false, init = "", ...o } = {}) => {
      const ctx = await browser.newContext({ viewport: VIEWPORTS[device], serviceWorkers: "block", colorScheme: "dark", ...o });
      made.push(ctx);
      const storage = [intro ? `localStorage.setItem("utopia:intro", "1");` : "", intro && !keepNote ? `localStorage.setItem("utopia:keepNoteSeen", "1");` : "", intro ? `localStorage.setItem("utopia:whatsnew", "2.7");` : ""].join("");
      const clipboard = clip ? `Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
        const clip = { writeText: async (s) => { window.__clip = String(s); }, readText: async () => window.__clip ?? "", write: async () => {}, read: async () => [] };
        for (const on of [navigator, Navigator.prototype]) try { Object.defineProperty(on, "clipboard", { configurable: true, get: () => clip }); } catch {}` : ""; // the instance, else its prototype: engines differ in which one takes
      // strings, not functions: the page has none of a function's helpers. A blank page and a sandboxed frame have no storage to write to.
      await ctx.addInitScript({ content: `try { ${storage} } catch {}\n${clipboard}\n${init}` });
      ctx.on("page", (p) => {
        p.on("pageerror", (e) => errors.push(`${label}: ${e.message}`));
        if (watch) p.on("console", (m) => m.type() === "error" && errors.push(`${label}: console ${m.text().slice(0, 200)}`));
      });
      return { ctx, page: await ctx.newPage() };
    });
    await Promise.all(made.map((c) => c.close().catch(() => undefined)));
  },
});

export const body = (p: Page) => p.textContent("body").then((x) => x ?? "");
/** Waits for a condition on the page text (no fixed sleeps); false on timeout. */
export const textHas = (p: Page, re: RegExp | string, timeout = 15000) =>
  p.waitForFunction(([src, flags, plain]) => (plain ? document.body.innerText.includes(src) : new RegExp(src, flags).test(document.body.innerText)), typeof re === "string" ? [re, "", true] as const : [re.source, re.flags, false] as const, { timeout }).then(() => true, () => false);
/** The consent screen on a first open: allow it when it comes, then wait for the app. */
/** A fresh app opens empty (ADR 0077): load its sample rows, as a person would with "Show me an example". */
export async function sample(p: Page, timeout = 6000) {
  const b = p.getByRole("button", { name: "Show me an example" });
  if (await b.waitFor({ timeout }).then(() => true, () => false)) { await b.click(); await p.waitForTimeout(500); }
}
/** An app opens with tagged sample rows (74993eca6): take them out the way a person does, with Home's one Clear. */
export async function clearSampleData(p: Page) {
  await p.goto(`${url}/`, { waitUntil: "networkidle" });
  await p.getByRole("button", { name: "Clear sample data" }).click();
  await p.getByText("Clear the sample data of every app?").waitFor();
  await p.getByRole("button", { name: "Clear sample data" }).last().click();
  await p.getByRole("button", { name: "Clear sample data" }).waitFor({ state: "detached" });
}
/** A pasted sync code asks first (nothing is paired before the yes): answer it. */
export async function confirmSync(p: Page) {
  await p.getByText("Sync with this code?", { exact: true }).waitFor({ timeout: 15000 });
  if (/settings\/storage/.test(p.url())) throw new Error("paired before the person said yes");
  await p.getByRole("button", { name: "Use this code", exact: true }).click();
  await p.waitForURL(/\/settings\/storage/, { timeout: 15000 });
}
export async function allowIfAsked(p: Page, timeout = 8000) {
  const b = p.getByRole("button", { name: "Allow & open" });
  await b.waitFor({ timeout }).then(() => b.click(), () => undefined);
}
/** Polls until `f` holds or `ms` pass. */
export const poll = async (f: () => Promise<boolean>, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await f()) return true; await new Promise((r) => setTimeout(r, 250)); } return f(); };

/** A static page server on a free port, for the sealed engine pages (games/<engine>/index.html). */
export async function serve(handler: RequestListener) {
  const server = createServer(handler);
  await new Promise<void>((res) => server.listen(0, "127.0.0.1", res));
  return { base: `http://127.0.0.1:${(server.address() as { port: number }).port}/`, close: () => void server.close() };
}

/** For a suite that opens its own pages: collect what they report in the returned array; any left at the end of a test fail it. */
export const trackErrors = () => {
  const errors: string[] = [];
  test.afterEach(() => { expect.soft([...new Set(errors)], "no page errors").toEqual([]); errors.length = 0; });
  return errors;
};

/** The sealed Board page, built from games/board/src when it isn't there yet. */
export const boardPage = () => {
  if (!existsSync("games/board/files/index.html")) execFileSync("node", ["games/board/build.mjs"], { stdio: "inherit" });
  return readFileSync("games/board/files/index.html");
};

export type Job = { id: string; route: string };
/** Every kept app (ADR 0187; every file in apps/ when the run names its apps) and apps/system/*, each with the route that opens it (the apps and crawl suites). */
export const appJobs = (named = false): Job[] => {
  const hold: { id: string }[] = existsSync("apps/hold.json") ? JSON.parse(readFileSync("apps/hold.json", "utf8")) : []; // held apps are not published or fetchable (same "id*" prefix match as scripts/publish.mts)
  const held = (id: string) => hold.some((h) => (h.id.endsWith("*") ? id.startsWith(h.id.slice(0, -1)) : id === h.id));
  const user = (named ? readdirSync("apps").filter((f) => f.endsWith(".utopia.json")) : keptFiles()).map((f) => ({ id: (JSON.parse(readFileSync(`apps/${f}`, "utf8")).utopia?.id as string) ?? f.replace(".utopia.json", ""), route: "" })).filter((j) => !held(j.id));
  const system = readdirSync("apps/system").filter((f) => f.endsWith(".utopia.json")).map((f) => f.replace(".utopia.json", "")).map((id) => ({ id: `system/${id}`, route: id === "home" ? "/" : existsSync(`src/app/${id}.tsx`) ? `/${id}` : `/settings/${id}` }));
  return [...user.map((j) => ({ ...j, route: `/app/${j.id}` })), ...system];
};

/** Console errors that are the test's own doing: the network is closed to every host but the local one, and the relay's 409 is the sync's normal retry. */
export const BENIGN_CONSOLE = /Failed to load resource|net::ERR_|status of 409|Service Worker registration blocked|expo-notifications|NetworkError|Load failed|fetch|AdwaitaLayoutTraits|blocked a JavaScript eval/i; // AdwaitaLayoutTraits: WebKit on Linux, its own media controls' icons; blocked eval: Firefox logs a library's probe for eval that the CSP refuses (the app runs on without it)

/** Texts a test clicks or fills, read from the app's JSON so a rename there fails here with the name, not as a timeout: `const [add] = words("habits", "New habit")`. */
export const words = (appId: string, ...texts: string[]): string[] => {
  const json = readFileSync(`apps/${appId}.utopia.json`, "utf8");
  for (const t of texts) if (!json.includes(JSON.stringify(t).slice(1, -1))) throw new Error(`apps/${appId}.utopia.json has no "${t}": renamed? update the test`);
  return texts;
};
