// What the browser checks share (share-check, onebox-check, apps-check): flags, one run per engine, a person = one browser context, a report.
//   --browser chromium,webkit,firefox (default: chromium,webkit)  --url http://localhost:8094  --relay http://localhost:8787
// WebKit is skipped on macOS (a keychain prompt), printed loudly; CI runs it on Linux, where there is no keychain.
// Each separate context is a separate person with its own storage. A check an engine can't do is skipped with the reason printed, never silently.
import { chromium, firefox, webkit, type Browser, type BrowserContext, type BrowserType, type Page } from "playwright";

export const ENGINES = { chromium, webkit, firefox } as const;
export type Engine = keyof typeof ENGINES;

const raw = process.argv.slice(2);
export const flag = (name: string): string | undefined => {
  const i = raw.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (i < 0) return undefined;
  return raw[i].includes("=") ? raw[i].split("=").slice(1).join("=") : raw[i + 1];
};
export const flags = {
  url: flag("url") ?? "http://localhost:8094",
  relay: flag("relay") ?? "http://localhost:8787",
  // supported: Chromium (Chrome, Edge, Android) and WebKit (Safari, every iPhone/iPad browser); Firefox on demand with --browser firefox
  browsers: (flag("browser") ?? "chromium,webkit").split(",").map((s) => s.trim()).filter(Boolean) as Engine[],
  only: (flag("only") ?? "").split(",").map((s) => s.trim()).filter(Boolean),
  shard: (flag("shard") ?? "1/1").split("/").map(Number) as [number, number],
  workers: Number(flag("workers") ?? 4),
};
/** WebKit is not run on macOS: its Playwright build asks the keychain for an item, a dialog on the owner's screen. It runs in CI on Linux (the e2e job in .github/workflows/ci.yml). */
export const SKIPPED: { browser: Engine; reason: string }[] = [];
if (process.platform === "darwin" && flags.browsers.includes("webkit")) {
  flags.browsers = flags.browsers.filter((b) => b !== "webkit");
  SKIPPED.push({ browser: "webkit", reason: "not run on macOS (its Playwright build prompts for a keychain item); CI runs it on Linux" });
  console.log(`SKIPPED webkit: ${SKIPPED[0].reason}`);
}
for (const b of flags.browsers) if (!(b in ENGINES)) throw new Error(`--browser: ${b} is not one of ${Object.keys(ENGINES).join(", ")}`);

export type Row = { browser: Engine; name: string; status: "pass" | "fail" | "skip"; note?: string };
export const rows: Row[] = [];

/** One engine's run: `check` records a pass or fail, `skip` records a reason. */
export class T {
  errors: string[] = [];
  constructor(readonly browser: Engine) {}
  check(name: string, pass: boolean, note = "") {
    rows.push({ browser: this.browser, name, status: pass ? "pass" : "fail", note: pass ? "" : note });
    console.log(`  ${pass ? "✓" : "✗"} [${this.browser}] ${name}${pass || !note ? "" : `: ${note}`}`);
    return pass;
  }
  skip(name: string, reason: string) {
    rows.push({ browser: this.browser, name, status: "skip", note: reason });
    console.log(`  - [${this.browser}] SKIPPED ${name}: ${reason}`);
  }
  /** A thrown step is a failed check, so one broken step doesn't hide the rest. */
  async step(name: string, f: () => Promise<unknown>) {
    try { await f(); return true; } catch (e) { return this.check(name, false, (e as Error).message.split("\n").slice(0, 4).join(" ")); }
  }
}

/** Runs `suite` in each wanted engine; one engine failing to launch is reported, not fatal to the others. */
export async function eachBrowser(suite: (browser: Browser, t: T) => Promise<void>) {
  for (const name of flags.browsers) {
    const t = new T(name), t0 = Date.now();
    console.log(`\n== ${name} ==`);
    let browser: Browser | undefined;
    try {
      browser = await (ENGINES[name] as BrowserType).launch();
      await suite(browser, t);
    } catch (e) {
      t.check(`${name} ran`, false, (e as Error).message.split("\n").slice(0, 4).join(" "));
    } finally {
      await browser?.close().catch(() => undefined);
    }
    console.log(`   ${name}: ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  }
}

type Person = { viewport?: { width: number; height: number }; label?: string; keepNote?: boolean };
/** A person: a context of their own (own localStorage and IndexedDB). The first-run intro is off, and so is Safari's "data may be deleted" note unless `keepNote` (it floats over the home box); the offline worker is blocked so nothing answers before the page does; page errors land in `t.errors`.
 *  Copying text is recorded in `window.__clip` (the clipboard API is permission-gated and differs per engine), so a "Copy link" can be read back. */
export async function person(browser: Browser, t: T, { viewport = { width: 1200, height: 900 }, label = "person", keepNote = false }: Person = {}): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ viewport, serviceWorkers: "block", colorScheme: "dark" });
  await ctx.addInitScript({
    content: `localStorage.setItem("utopia:intro", "1");${keepNote ? "" : `localStorage.setItem("utopia:keepNoteSeen", "1");`}
      Object.defineProperty(navigator, "share", { configurable: true, value: undefined }); // "Share link" copies instead of opening the system sheet
      const clip = { writeText: async (s) => { window.__clip = String(s); }, readText: async () => window.__clip ?? "", write: async () => {}, read: async () => [] };
      for (const on of [navigator, Navigator.prototype]) try { Object.defineProperty(on, "clipboard", { configurable: true, get: () => clip }); } catch {} // the instance, else its prototype: engines differ in which one takes`,
  });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => t.errors.push(`${label}: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && !/ERR_INTERNET_DISCONNECTED|Loading module .* failed/.test(m.text()) && t.errors.push(`${label}: console ${m.text().slice(0, 200)}`)); // while a check takes a device offline, a screen's code not yet loaded can't load (no service worker in checks)
  return { ctx, page };
}

export const body = (p: Page) => p.textContent("body").then((x) => x ?? "");
/** Waits for a condition on the page text (no fixed sleeps); false on timeout. */
export const textHas = (p: Page, re: RegExp | string, timeout = 15000) =>
  p.waitForFunction(([src, flags, plain]) => (plain ? document.body.innerText.includes(src) : new RegExp(src, flags).test(document.body.innerText)), typeof re === "string" ? [re, "", true] as const : [re.source, re.flags, false] as const, { timeout }).then(() => true, () => false);

/** The consent screen on a first open: allow it when it comes, then wait for the app. */
export async function allowIfAsked(p: Page, timeout = 8000) {
  const b = p.getByRole("button", { name: "Allow & open" });
  await b.waitFor({ timeout }).then(() => b.click(), () => undefined);
}

export function summary(title: string) {
  const bad = rows.filter((r) => r.status === "fail"), skipped = rows.filter((r) => r.status === "skip");
  console.log(`\n${title}`);
  for (const b of flags.browsers) {
    const mine = rows.filter((r) => r.browser === b);
    console.log(`  ${b.padEnd(9)} ${mine.filter((r) => r.status === "pass").length} pass, ${mine.filter((r) => r.status === "fail").length} fail, ${mine.filter((r) => r.status === "skip").length} skipped`);
  }
  SKIPPED.forEach((r) => console.log(`  skipped [${r.browser}] everything: ${r.reason}`));
  skipped.forEach((r) => console.log(`  skipped [${r.browser}] ${r.name}: ${r.note}`));
  bad.forEach((r) => console.log(`  FAILED [${r.browser}] ${r.name}${r.note ? `: ${r.note}` : ""}`));
  return bad.length ? 1 : 0;
}
