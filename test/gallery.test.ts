import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { inflateSync } from "fflate";
import { run } from "@utopia/blocks/playground";
import { fromLink } from "@utopia/device/device";
import { unb64 } from "@utopia/util/bytes";

const out = mkdtempSync(join(tmpdir(), "gallery-"));
const files = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(d, e.name)) : [join(d, e.name)]));
afterAll(() => rmSync(out, { recursive: true, force: true }));

describe("gallery generator", () => {
  beforeAll(() => { writeLlms(); execFileSync("npx", ["tsx", "scripts/gallery.mts", out], { stdio: "pipe" }); }, 120_000);
  const writeLlms = () => execFileSync("npx", ["tsx", "scripts/llms.mts", out], { stdio: "pipe" });
  const pages = () => files(join(out, "gallery/t")).filter((f) => f.endsWith(".html"));
  const html = (f: string) => readFileSync(f, "utf8");

  it("writes a page per short template, Workspace template and app, each with its own SEO tags", () => {
    const want = readdirSync("templates/short").length + readdirSync("templates/workspace").filter((f) => f.endsWith(".utopia.json")).length + readdirSync("apps").filter((f) => f.endsWith(".utopia.json")).length;
    expect(pages().length).toBe(want);
    const habits = html(join(out, "gallery/t/short-habits.html"));
    expect(habits).toMatch(/<title>Habits · /);
    for (const k of ["description", "og:title", "og:description", "og:url"]) expect(habits).toContain(`"${k}"`);
    expect(habits).toContain("Open / Remix");
    expect(habits).toContain("wa.me/?text=");
    expect(habits).toContain("<svg"); // the QR
    expect(habits).toContain("name: Habits"); // the short YAML source
  });

  it("Open on a template carries the app: the link opens as the expanded app", () => {
    const href = /href="(\/open#z[^"]+)"/.exec(html(join(out, "gallery/t/short-habits.html")))![1]!;
    expect(fromLink(href).pkg.utopia.id).toBeTruthy();
    expect(fromLink(href).pkg.name).toBe("Habits");
    expect(JSON.parse(new TextDecoder().decode(inflateSync(unb64(href.slice(href.indexOf("#z") + 2)))))).not.toHaveProperty("lists"); // the full app, not the short file
  });

  it("the sitemap lists every page and no gallery link is broken", () => {
    const map = readFileSync(join(out, "sitemap.xml"), "utf8");
    expect(map).toContain("/gallery/playground");
    for (const f of pages().filter((f) => !html(f).includes("http-equiv"))) expect(map).toContain(`/gallery/t/${f.replace(/^.*\//, "").replace(/\.html$/, "")}<`);
    const all = files(join(out, "gallery")).filter((f) => f.endsWith(".html"));
    const broken: string[] = [];
    for (const f of all) for (const [, h] of html(f).matchAll(/(?:href|src)="(\/gallery\/[^"#]*)/g)) {
      const p = join(out, h!);
      if (!existsSync(p) && !existsSync(`${p}.html`) && !existsSync(join(p, "index.html"))) broken.push(`${f.slice(out.length)} -> ${h}`);
    }
    expect(broken.slice(0, 5)).toEqual([]);
  });

  it("llms.txt gains a Templates section and the index lists categories and search", () => {
    expect(readFileSync(join(out, "llms.txt"), "utf8")).toMatch(/## Templates[\s\S]*short-habits/);
    const index = html(join(out, "gallery/index.html"));
    expect(index).toContain('id="q"');
    expect(index).toContain('class="cat"');
    expect(index.match(/class="card"/g)!.length).toBeLessThan(270); // 263 cards = real apps (71 more formerly aliased ids became apps in GF3, 192 + 71; 42 formerly aliased ids are kept apps now; the showcase and 2.8 family members add more); aliased ids have no card, which would be 40+ more
    expect(index.match(/<b>Habits<\/b>/g)!.length).toBe(1);
    expect(index).not.toContain("Habits: habits.");
    expect(html(join(out, "gallery/t/app-action-items.html"))).toContain("http-equiv=\"refresh\""); // an old id redirects to its template
  });
});

describe("playground run()", () => {
  const src = readFileSync("templates/short/habits.utopia.yaml", "utf8");
  it("expands short YAML to the full app and a preview", () => {
    const r = run(src);
    expect(r.ok && r.app.spec).toBe("2");
    expect(r.ok && r.blueprint?.lists[0]?.key).toBe("habits");
  });
  it("names the line and column of a wrong field type", () => {
    const r = run(src.replace("streak: number", "streak: numbr"));
    expect(r).toMatchObject({ ok: false, line: 11 });
    expect(!r.ok && r.col).toBeGreaterThan(1);
    expect(!r.ok && r.message).toMatch(/unknown type "numbr"/);
  });
  it("names the line of a YAML syntax error and of a missing name", () => {
    expect(run("name: X\nlists:\n  a: [b\n")).toMatchObject({ ok: false });
    expect(run("lists:\n  a: [x]\n")).toMatchObject({ ok: false, message: expect.stringContaining("name") });
  });
});

describe("playground page", () => {
  const open = async (hash: string) => {
    const el = () => ({ value: "name: Start\nlists:\n  things: [name]\n", innerHTML: "", textContent: "", hidden: false, dataset: {} as Record<string, string>, href: "" }), at: Record<string, ReturnType<typeof el>> = { src: el(), out: el(), err: el(), open: el(), wa: el() };
    vi.stubGlobal("document", { getElementById: (id: string) => at[id] ?? null, documentElement: { dataset: {} } });
    vi.stubGlobal("location", { hash, origin: "https://apps.example.com" });
    vi.resetModules();
    try { await import("../scripts/gallery-client"); } finally { vi.unstubAllGlobals(); }
    return at;
  };
  it("a link's description is shown as text, never run as markup", async () => {
    const app = JSON.parse(readFileSync("apps/habits.utopia.json", "utf8"));
    const at = await open(`#src=${encodeURIComponent(JSON.stringify({ ...app, description: "<img src=x onerror=alert(1)>" }))}`);
    expect(at.err.textContent).toBe("");
    expect(at.out.innerHTML).toBe("<p>&lt;img src=x onerror=alert(1)&gt;</p>");
  });
  it("a cut-off link leaves the starter text working", async () => {
    const at = await open("#src=%");
    expect(at.src.value).toContain("Start");
    expect(at.out.innerHTML).toContain("<table>");
  });
});
