// Help (/docs) coverage: every Settings section, connector, native op and workflow trigger has a guide or reference entry,
// the generated reference and the bundle are current, and every link between pages lands on a page.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BUILT_INS as CONNECTORS } from "@utopia/runtime/builtins";
import { NATIVE, PERMISSIONS } from "@utopia/runtime/package";
import { HELP } from "../src/shell/docs/help";
import { docHref, resolveLink, searchDocs } from "../src/shell/docs/links";
import type { DocPage } from "@utopia/docs/content.gen";
import { SECTION_META } from "../src/shell/settings/catalog";
// @ts-expect-error tsx-only script path
import { pages, parse, stale } from "../scripts/docs-ref.mts";

const PAGES = (pages as () => DocPage[])(); // as the bundle has them (the bundle itself requires PNGs, which Node can't load)

const read = (f: string) => readFileSync(f, "utf8");
const guide = Object.fromEntries(readdirSync("docs/guide").filter((f) => f.endsWith(".md")).map((f) => [f.slice(0, -3), read(`docs/guide/${f}`)]));
const ref = (name: string) => read(`docs/reference/${name}.md`);
const flows = read("packages/runner/flows.ts");
const TRIGGERS = [...JSON.parse(/\bON = (\[[^\]]+\])/.exec(flows)![1]) as string[], ...[...flows.matchAll(/addWhen\("(\w+)"/g)].map((m) => m[1])];

it("the generated reference and the /docs bundle are current (run: npx tsx scripts/docs-ref.mts)", () => {
  expect((stale as () => string[])()).toEqual([]);
});

describe("coverage", () => {
  it("every Settings section has a Help page", () => {
    for (const { id } of SECTION_META) {
      expect(HELP[id], `Settings section "${id}" has no entry in src/shell/docs/help.ts`).toBeTruthy();
      expect(guide[HELP[id]], `help for "${id}" points at docs/guide/${HELP[id]}.md, which doesn't exist`).toBeTruthy();
    }
  });
  it("every built-in connector is in the guide and the reference", () => {
    for (const c of Object.values(CONNECTORS)) {
      expect(ref("connectors"), c.id).toContain(`\`${c.id}\``);
      expect(guide.connectors.toLowerCase(), `docs/guide/connectors.md doesn't mention ${c.name}`).toContain(c.name.split(" (")[0].toLowerCase());
    }
  });
  it("every native op and permission is in the reference", () => {
    for (const k of Object.keys(NATIVE)) expect(ref("native"), k).toContain(`| \`${k}\` |`);
    for (const p of PERMISSIONS) expect(ref("native"), p).toContain(`| \`${p}\` |`);
  });
  it("every workflow trigger is in the reference and the guide", () => {
    expect(TRIGGERS.length).toBeGreaterThanOrEqual(9);
    for (const t of TRIGGERS) {
      expect(ref("triggers"), t).toContain(`| \`${t}\` |`);
      expect(guide.workflows.toLowerCase(), `docs/guide/workflows.md doesn't cover the "${t}" trigger`).toContain(t);
    }
  });
});

describe("pages", () => {
  it("each has a title and a summary", () => {
    for (const [slug, md] of Object.entries(guide)) {
      const m = parse(md) as { title: string; summary: string };
      expect(m.title, slug).toBeTruthy();
      expect(m.summary, slug).toBeTruthy();
    }
  });
  it("every link to another page lands on one", () => {
    const routes = new Set(PAGES.map((p) => (p.section === "guide" ? docHref(p.slug) : `/docs/${p.slug}`)));
    for (const p of PAGES)
      for (const [, href] of p.body.matchAll(/\]\(([^)\s]+)\)/g)) {
        if (href.startsWith("img/")) continue;
        const to = resolveLink(p.slug, href);
        if (to && "route" in to) expect(routes.has(to.route), `${p.slug} links to ${href}`).toBe(true);
        else if (href.endsWith(".md")) throw new Error(`${p.slug}: link ${href} goes nowhere`);
      }
  });
  it("nothing personal: no email addresses or phone numbers", () => {
    for (const p of PAGES) {
      expect(p.body, p.slug).not.toMatch(/[\w.+-]+@[\w-]+\.[a-z]{2,}/i);
      expect(p.body, p.slug).not.toMatch(/\+?\d{1,3}[ -]?\(?\d{3}\)?[ -]\d{3}[ -]\d{4}/);
    }
  });
});

describe("links and search", () => {
  it("resolves relative links the way they read on GitHub", () => {
    expect(resolveLink("storage", "workflows.md")).toEqual({ route: "/docs/workflows" });
    expect(resolveLink("storage", "index.md")).toEqual({ route: "/docs" });
    expect(resolveLink("storage", "../reference/native.md#x")).toEqual({ route: "/docs/reference/native" });
    expect(resolveLink("reference/native", "connectors.md")).toEqual({ route: "/docs/reference/connectors" });
    expect(resolveLink("reference/native", "../guide/workflows.md")).toEqual({ route: "/docs/workflows" });
    expect(resolveLink("storage", "https://example.com")).toEqual({ url: "https://example.com" });
    expect(resolveLink("storage", "packages/runner/README")).toBeNull();
  });
  it("finds pages by any words, titles first", () => {
    expect(searchDocs(PAGES, "workflow battery")[0]?.page.slug).toBeTruthy();
    expect(searchDocs(PAGES, "Workflows")[0].page.title).toMatch(/Workflow/);
    expect(searchDocs(PAGES, "zzqqxx")).toEqual([]);
    expect(searchDocs(PAGES, "  ")).toEqual([]);
  });
});
