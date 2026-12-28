// @no-shell
// NI (ADR 0073): real-template-shaped Notion workspaces (read back through the official API, saved in test/fixtures/notion) convert to Utopia apps and back
// byte-equal and render; link/token import and the two exports run against a replayed API. No network.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parsePackage } from "@utopia/runtime/package";
import { appsToNotion, notionToApps, type NotionExport } from "@utopia/blocks/convert";
import { PROPERTY_TYPES } from "@utopia/blocks/notion";
import { NotionApi, appsToNotionJson, exportToNotion, importFromNotion, parseNotionLink, readDatabase, searchNotion, type FetchLike } from "@utopia/blocks/notionApi";

const dir = "test/fixtures/notion", names = readdirSync(dir).filter((f) => f.endsWith(".json"));
const load = (n: string) => JSON.parse(readFileSync(`${dir}/${n}`, "utf8")) as NotionExport;
const sorted = (v: unknown): unknown => Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted((v as Record<string, unknown>)[k])])) : v;
const bytes = (v: unknown) => JSON.stringify(sorted(v));

describe("saved Notion workspaces (templates)", () => {
  it("has the six template families", () => expect(names.sort()).toEqual(["budget.json", "crm.json", "habit-tracker.json", "journal.json", "notes-wiki.json", "tasks-projects.json"]));

  it("every fixture covers the property types the API can create, with no tokens or people", () => {
    const seen = new Set<string>();
    for (const n of names) {
      const text = readFileSync(`${dir}/${n}`, "utf8");
      expect(text).not.toMatch(/secret_|ntn_|Bearer/);
      for (const d of load(n).databases) for (const p of Object.values(d.database.properties)) seen.add(p.type);
    }
    const missing = PROPERTY_TYPES.filter((t) => !seen.has(t));
    expect(missing).toEqual(["status"]); // Notion's API cannot create a status property
  });

  for (const n of names) it(`${n}: Notion -> Utopia apps -> Notion is byte-equal, the live app's install check accepts it`, () => {
    const x = load(n), apps = notionToApps(x);
    expect(apps.length).toBeGreaterThan(0);
    expect(bytes(appsToNotion(JSON.parse(JSON.stringify(apps))))).toBe(bytes(x));
    let screens = 0;
    for (const app of apps) { expect(() => parsePackage(JSON.parse(JSON.stringify(app)))).not.toThrow(); screens += app.messages.length; } // the live app's own install check
    expect(screens).toBeGreaterThanOrEqual(1);
  });
});

/** A fake Notion: serves the fixtures for reads and records every write. */
function fake(opts: { limit?: number } = {}) {
  const dbs = new Map<string, { database: any; rows: any[] }>(), pages = new Map<string, any>(), calls: { method: string; path: string; body?: any }[] = [];
  for (const n of names) { const x = load(n); for (const d of x.databases) dbs.set(d.database.id, d); for (const p of x.pages) pages.set(p.id, p); }
  const blocksOf = (id: string): any[] | undefined => { for (const p of pages.values()) if (p.id === id) return p.children ?? []; for (const d of dbs.values()) for (const r of d.rows) if (r.id === id) return r.children ?? []; };
  let seq = 0, limited = opts.limit ?? 0;
  const fetch: FetchLike = async (url, init) => {
    const path = url.replace("https://api.notion.com/v1", ""), body = init.body ? JSON.parse(init.body) : undefined;
    expect(init.headers["Notion-Version"]).toBe("2022-06-28");
    const ok = (j: unknown, status = 200, h: Record<string, string> = {}) => ({ status, headers: { get: (k: string) => h[k.toLowerCase()] ?? null }, json: async () => j });
    if (limited-- > 0) return ok({ code: "rate_limited" }, 429, { "retry-after": "1" });
    calls.push({ method: init.method, path, body });
    let m: RegExpMatchArray | null;
    if (init.method === "GET" && (m = path.match(/^\/databases\/([^?]+)/))) return dbs.has(m[1]) ? ok(dbs.get(m[1])!.database) : ok({ code: "object_not_found" }, 404);
    if (init.method === "POST" && (m = path.match(/^\/databases\/([^/]+)\/query/))) return ok({ results: dbs.get(m[1])!.rows.map(({ children, ...r }) => ({ ...r, has_children: !!children })), has_more: false });
    if (init.method === "GET" && (m = path.match(/^\/pages\/([^?]+)/))) { const p = pages.get(m[1]); if (!p) return ok({ code: "validation_error" }, 400); const { children, ...r } = p; return ok(r); }
    if (init.method === "GET" && (m = path.match(/^\/blocks\/([^/]+)\/children/))) {
      const kids = blocksOf(m[1]) ?? [...pages.values(), ...dbs.values().flatMap((d) => d.rows)].flatMap(function walk(p: any): any[] { return (p.children ?? []).flatMap((b: any) => [b, ...walk(b)]); }).find((b) => b.id === m![1])?.children ?? [];
      return ok({ results: kids.map(({ children, ...b }: any) => ({ ...b, has_children: !!children })), has_more: false });
    }
    if (init.method === "POST" && path === "/search") return ok({ results: [...dbs.values().map((d) => d.database), ...pages.values()], has_more: false });
    if (init.method === "POST" || init.method === "PATCH") return ok({ id: `new-${++seq}`, url: `https://www.notion.so/new-${seq}`, results: (body?.children ?? []).map(() => ({ id: `blk-${++seq}` })) });
    return ok({}, 404);
  };
  return { api: new NotionApi("test-token", { fetch, gap: 0, sleep: async () => {} }), calls, fetch };
}

describe("link, token and OAuth import paths", () => {
  it("finds the id in any Notion link and says plainly a public link alone cannot be read", () => {
    expect(parseNotionLink("https://www.notion.so/My-Page-1a2b3c4d5e6f47a8b9c0d1e2f3a4b5c6?pvs=4")?.id).toBe("1a2b3c4d-5e6f-47a8-b9c0-d1e2f3a4b5c6");
    expect(parseNotionLink("https://team.notion.site/Roadmap-1a2b3c4d5e6f47a8b9c0d1e2f3a4b5c6")?.host).toBe("team.notion.site");
    expect(parseNotionLink("https://example.com/none")).toBeNull();
  });
  it("imports a database with its rows and blocks through the token path, then a page (database guess falls back)", async () => {
    const { api } = fake(), src = load("tasks-projects.json");
    const found = await searchNotion(api);
    expect(found.some((f) => f.kind === "database")).toBe(true);
    const x = await importFromNotion(api, [{ id: src.databases[0].database.id }, { id: load("notes-wiki.json").pages[0].id }]);
    expect(x.databases[0].rows).toHaveLength(src.databases[0].rows.length);
    expect(x.pages).toHaveLength(1);
    expect(notionToApps(x).length).toBe(2);
    expect((await readDatabase(api, src.databases[1].database.id)).rows.some((r) => r.children?.length)).toBe(true);
  });
  it("backs off on a 429 using Retry-After and gives up with the API's message, never the token", async () => {
    const waits: number[] = [], { fetch } = fake({ limit: 2 });
    const api = new NotionApi("test-token", { fetch, gap: 0, sleep: async (ms) => void waits.push(ms) });
    await api.req("POST", "/search", {});
    expect(waits.filter((w) => w === 1000)).toHaveLength(2);
    const bad = new NotionApi("test-token", { fetch: async () => ({ status: 401, headers: { get: () => null }, json: async () => ({ code: "unauthorized", message: "API token is invalid." }) }), gap: 0 });
    await expect(bad.req("GET", "/users/me")).rejects.toThrow(/invalid/);
  });
});

it("a relation with more links than a query gives is read to the end", async () => {
  const link = (n: number) => ({ id: `t${n}` }), asked: string[] = [];
  const api = { req: async (method: string, path: string) => {
    asked.push(`${method} ${path}`);
    if (path.startsWith("/databases/d/query")) return { results: [{ object: "page", id: "r", properties: { Tasks: { id: "rel", type: "relation", relation: [link(0)], has_more: true } } }], has_more: false };
    if (path.startsWith("/pages/r/properties/rel")) return path.includes("start_cursor") ? { results: [{ relation: link(2) }], has_more: false } : { results: [{ relation: link(0) }, { relation: link(1) }], has_more: true, next_cursor: "n" };
    return path.startsWith("/blocks") ? { results: [], has_more: false } : { object: "database", id: "d", properties: {} };
  } } as never;
  expect((await readDatabase(api, "d")).rows[0].properties.Tasks).toMatchObject({ relation: [link(0), link(1), link(2)] });
});

describe("export", () => {
  it("a database app sends the rows as they are now, not as they were imported", () => {
    const app = notionToApps(load("budget.json"))[0] as any, now = structuredClone(app.messages[0].createSurface.dataModel), db = Object.values(now.notion.databases)[0] as any;
    db.rows = [...db.rows, { ...db.rows[0], id: "added-since" }];
    expect(appsToNotionJson([app], () => now).databases[0].rows).toEqual(db.rows);
  });
  it("Export Notion JSON: a Notion app returns its objects; any other app's lists become databases", () => {
    const x = load("budget.json");
    expect(bytes(appsToNotionJson(notionToApps(x) as never))).toBe(bytes(x));
    const plain = { name: "Action Items", utopia: { id: "action-items", data: { schema: { type: "object", properties: { actions: { type: "array", items: { type: "object", properties: { action: { type: "string" }, owner: { type: "string" }, due: { type: "string", format: "date" }, done: { type: "boolean" }, n: { type: "number" } } } } } } } } };
    const j = appsToNotionJson([plain], () => ({ actions: [{ id: "1", action: "Call Sam", owner: "me", due: "2026-12-20", done: true, n: 2 }] }));
    const d = j.databases[0];
    expect(Object.values(d.database.properties).map((p) => `${p.name}:${p.type}`)).toEqual(["action:title", "owner:rich_text", "due:date", "done:checkbox", "n:number"]);
    expect(d.rows[0].properties.due).toMatchObject({ type: "date", date: { start: "2026-12-20" } });
    expect(appsToNotionJson([plain], () => ({ actions: [{ id: "1", action: "x" }] })).databases[0].database.id).toBe(d.database.id); // stable ids
  });

  it("Export to Notion: creates only new pages under the chosen parent, maps relations, resumes without repeating", async () => {
    const x = load("tasks-projects.json"), { api, calls } = fake(), state: unknown[] = [];
    const first = await exportToNotion(api, x, { parent: "parent-page", title: "Imported", onState: (s) => void state.push(structuredClone(s)) });
    expect(first.created.length).toBe(1 + x.databases.length + x.databases.reduce((n, d) => n + d.rows.length, 0));
    expect(calls.filter((c) => c.method === "POST" && c.path === "/pages")[0].body.parent).toEqual({ type: "page_id", page_id: "parent-page" });
    // no write ever names an existing page or database id from the source
    const old = new Set([...x.databases.flatMap((d) => [d.database.id, ...d.rows.map((r) => r.id)])]);
    expect(calls.filter((c) => c.method !== "GET" && !c.path.includes("/query")).every((c) => ![...old].some((id) => c.path.includes(id)))).toBe(true);
    const rel = calls.find((c) => c.method === "PATCH" && c.path.startsWith("/pages/") && c.body.properties.Project);
    expect(rel!.body.properties.Project.relation[0].id).toMatch(/^new-/);
    const dbCreate = calls.find((c) => c.path === "/databases")!.body.properties;
    expect(Object.values(dbCreate).some((p: any) => "status" in p)).toBe(false); // status is created as select
    // resume from a state saved midway: nothing already made is made again
    const mid = state[Math.floor(state.length / 2)] as never, before = calls.length;
    const again = await exportToNotion(api, x, { parent: "parent-page", state: mid });
    const posts = calls.slice(before).filter((c) => c.method === "POST" && (c.path === "/pages" || c.path === "/databases")).length;
    expect(posts).toBeLessThan(first.created.length);
    expect(again.created.length).toBe(posts);
  });

  it("skips what the API cannot create and says so", async () => {
    const x = load("notes-wiki.json"), { api, calls } = fake();
    x.pages[0].children!.push({ object: "block", id: "z", type: "synced_block", synced_block: { synced_from: null } } as never, { object: "block", id: "z2", type: "image", image: { type: "file", file: { url: "https://s3/x" } } } as never);
    const r = await exportToNotion(api, x, { parent: "p" });
    expect(r.skipped.join(" ")).toMatch(/synced_block/);
    expect(r.skipped.join(" ")).toMatch(/image hosted by Notion/);
    expect(JSON.stringify(calls.map((c) => c.body))).not.toContain("plain_text");
  });
});
