// @isolate: reads module-level state other files change when files share a worker (the key ring; natives other tests register; globalThis.location), so it gets its own module graph (vitest.config.mts DIRTY)
// Utopia everywhere (ADR 0067): public/run.html + run.js turn a .utopia.json (URL or file) into a link the web app's open route runs, with nothing installed.
// The test drives the page's own script headlessly with apps/notes.utopia.json, then opens the link the way the web app does and runs the app.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { compile } from "../scripts/lib/catalog";
import { fromLink } from "@utopia/device/device";
import { AppRuntime } from "@utopia/runtime/runtime";
import { loadTypes } from "@utopia/runtime/typefns";
import { createRequire } from "node:module";

const run = createRequire(import.meta.url)("../public/run.js") as { openLink: (t: string, base?: string) => string; fromUrl: (u: string, b?: string, f?: unknown) => Promise<string>; start: (d: unknown, l: unknown, f?: unknown) => Promise<void> };
const text = readFileSync("apps/notes.utopia.json", "utf8");

describe("standalone web runtime page", () => {
  it("page has the URL box, the file picker, a strict CSP and no inline script", () => {
    const html = readFileSync("public/run.html", "utf8");
    expect(html).toMatch(/id="url"[\s\S]*id="file"[\s\S]*id="msg"/);
    expect(html).toContain("script-src 'self'");
    expect(html).not.toMatch(/<script>[^<]/);
  });

  it("loads apps/notes.utopia.json by file, opens as the web app would, and runs it", async () => {
    const link = run.openLink(text);
    expect(link).toMatch(/^\.\/open#[A-Za-z0-9_-]+$/);
    const { pkg } = fromLink(link); // the web app's own open route decoding and checks
    expect(pkg.utopia.id).toBe("notes");
    const notes = compile(JSON.parse(text)); await loadTypes(notes); // the date library loads on demand: useApp.ts loads it and starts the app again
    const rt = new AppRuntime(notes, undefined, { toast: () => {} });
    expect(rt.failures).toEqual([]);
    expect(Object.keys(rt.data).length).toBeGreaterThan(0);
  });

  it("loads it by URL through the page's own event wiring", async () => {
    const els: Record<string, { value?: string; textContent?: string; on: Record<string, (e?: unknown) => void> }> = {};
    const doc = { getElementById: (id: string) => (els[id] ??= { on: {} }) };
    for (const id of ["url", "file", "open", "msg"]) doc.getElementById(id);
    const wire = (id: string) => ((els[id] as unknown as { addEventListener: unknown }).addEventListener = (n: string, f: (e?: unknown) => void) => void (els[id].on[n] = f));
    wire("file"); wire("open");
    const loc = { href: "https://site.test/run.html", search: "?app=" + encodeURIComponent("https://example.com/apps/notes.utopia.json") };
    const asked: string[] = [];
    await run.start(doc, loc, async (u: string) => (asked.push(u), { ok: true, status: 200, text: async () => text }));
    expect(asked).toEqual(["https://example.com/apps/notes.utopia.json"]);
    expect(fromLink(loc.href).pkg.utopia.id).toBe("notes");
  });

  it("says plainly when it is not an app, and refuses plain http", async () => {
    expect(() => run.openLink("not json")).toThrow(/isn't a JSON app file/);
    expect(() => run.openLink("{\"a\":1}")).toThrow(/no "utopia" section/);
    await expect(run.fromUrl("http://example.com/x.utopia.json", undefined, async () => ({ ok: true, text: async () => text }))).rejects.toThrow(/https/);
  });
});
