// Notion's official REST API (ADR 0073): read pages and databases into a NotionExport, and write one back as NEW pages
// (never touching existing ones). Rate-limit aware (3 requests/s, Retry-After), resumable (state records every created id).
// Only documented endpoints. The fetch is injected: tests replay saved fixtures, nothing here touches the network itself.
import { NOTION_API_VERSION, type NotionExport, type UtopiaApp } from "./convert";
import { utcDay } from "@utopia/util/date";
import { appsToNotion } from "./convert";
import type { Block, Database, Page, PropertySchema, PropertyValue, RichText } from "./notion";
import { fnvHex4 } from "@utopia/util/hash";
import { walk } from "./notionTree";

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<{ status: number; headers: { get(k: string): string | null }; json(): Promise<unknown> }>;
export type ApiOptions = { fetch?: FetchLike; base?: string; /** Minimum ms between requests (Notion allows about 3 a second). 0 in tests. */ gap?: number; sleep?: (ms: number) => Promise<void>; retries?: number };

export class NotionError extends Error { constructor(public status: number, public code: string, message: string) { super(message); } }

/** A thin client: bearer token, the pinned API version, backoff on 429 and 5xx. The token is never logged or put in an error. */
export class NotionApi {
  private last = 0;
  constructor(private token: string, private o: ApiOptions = {}) {}
  async req<T = any>(method: string, path: string, body?: unknown): Promise<T> {
    const f = this.o.fetch ?? (globalThis.fetch as unknown as FetchLike), sleep = this.o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    for (let tries = 0; ; tries++) {
      const wait = (this.o.gap ?? 340) - (Date.now() - this.last);
      if (wait > 0) await sleep(wait);
      this.last = Date.now();
      const r = await f(`${this.o.base ?? "https://api.notion.com/v1"}${path}`, { method, headers: { Authorization: `Bearer ${this.token}`, "Notion-Version": NOTION_API_VERSION, "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      if ((r.status === 429 || r.status >= 500) && tries < (this.o.retries ?? 4)) {
        const ra = Number(r.headers.get("retry-after"));
        await sleep(r.status === 429 && ra > 0 ? ra * 1000 : 500 * 2 ** tries);
        continue;
      }
      const j = (await r.json().catch(() => ({}))) as { code?: string; message?: string };
      if (r.status >= 400) throw new NotionError(r.status, j.code ?? "error", j.message ?? `Notion said ${r.status}`);
      return j as T;
    }
  }
}

// ---- links ----
/** The page or database id inside a pasted Notion link (or a bare id), dashed; null if there is none. */
export function parseNotionLink(text: string): { id: string; host: string } | null {
  const t = text.trim();
  let host = "", path = t;
  try { const u = new URL(t); host = u.hostname; path = u.pathname; } catch { /* a bare id */ }
  const m = path.replace(/-/g, "").match(/([0-9a-f]{32})(?![0-9a-f])/i);
  if (!m) return null;
  const h = m[1].toLowerCase();
  return { id: `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`, host };
}
/** Said plainly in the UI: Notion's official API reads only what an integration was shared with, so a public link alone cannot be fetched. */
export const PUBLIC_LINK_NOTE = "Notion's official API can't read a public page without an integration token or a Notion sign-in. Paste an integration token (and share the page with it), sign in with Notion, or import a Notion export file instead.";

// ---- read ----
const plainTitle = (rt: RichText | undefined) => (rt ?? []).map((r) => r.plain_text ?? "").join("");
export type Found = { id: string; kind: "page" | "database"; title: string; url?: string };

/** Pages and databases the token can see (Notion's /search), newest edited first. */
export async function searchNotion(api: NotionApi, query = ""): Promise<Found[]> {
  const out: Found[] = [];
  let cursor: string | undefined;
  do {
    const r = await api.req<{ results: any[]; has_more: boolean; next_cursor: string | null }>("POST", "/search", { query, page_size: 100, ...(cursor ? { start_cursor: cursor } : {}), sort: { direction: "descending", timestamp: "last_edited_time" } });
    for (const x of r.results) {
      if (x.in_trash || x.archived) continue;
      const title = x.object === "database" ? plainTitle(x.title) : plainTitle((Object.values(x.properties ?? {}).find((p: any) => p.type === "title") as any)?.title);
      out.push({ id: x.id, kind: x.object, title: title || "Untitled", url: x.url });
    }
    cursor = r.has_more ? r.next_cursor ?? undefined : undefined;
  } while (cursor && out.length < 1000);
  return out;
}

async function all<T>(api: NotionApi, method: string, path: string, body?: Record<string, unknown>): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | undefined;
  do {
    const q = method === "GET" ? `${path}${path.includes("?") ? "&" : "?"}page_size=100${cursor ? `&start_cursor=${cursor}` : ""}` : path;
    const r = await api.req<{ results: T[]; has_more: boolean; next_cursor: string | null }>(method, q, method === "GET" ? undefined : { ...body, page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) });
    out.push(...r.results);
    cursor = r.has_more ? r.next_cursor ?? undefined : undefined;
  } while (cursor);
  return out;
}

/** A block's children as a tree (`children`), page content or nested; a child page or database stays a reference. */
export async function readBlocks(api: NotionApi, id: string): Promise<Block[]> {
  const blocks = await all<Block>(api, "GET", `/blocks/${id}/children`);
  for (const b of blocks) if (b.has_children && b.type !== "child_page" && b.type !== "child_database") b.children = await readBlocks(api, b.id);
  return blocks;
}
async function readPage(api: NotionApi, id: string): Promise<Page> {
  const p = await api.req<Page>("GET", `/pages/${id}`);
  const children = await readBlocks(api, id);
  return children.length ? { ...p, children } : p;
}
export async function readDatabase(api: NotionApi, id: string): Promise<{ database: Database; rows: Page[] }> {
  const database = await api.req<Database>("GET", `/databases/${id}`);
  const rows = await all<Page>(api, "POST", `/databases/${id}/query`, {});
  const out: Page[] = [];
  for (const r of rows) for (const v of Object.values(r.properties) as (PropertyValue & { has_more?: boolean })[]) if (v.type === "relation" && v.has_more) { // a query gives the first 25 links only
    v.relation = (await all<{ relation: { id: string } }>(api, "GET", `/pages/${r.id}/properties/${v.id}`)).map((x) => x.relation); v.has_more = false;
  }
  for (const r of rows) { const children = await readBlocks(api, r.id); out.push(children.length ? { ...r, children } : r); }
  return { database, rows: out };
}

/** Everything under the chosen pages and databases, as one export ready for notionToApps. Reads only; `kind` skips a guess. */
export async function importFromNotion(api: NotionApi, targets: { id: string; kind?: "page" | "database" }[]): Promise<NotionExport> {
  const out: NotionExport = { databases: [], pages: [] };
  for (const t of targets) {
    const tryDb = async () => out.databases.push(await readDatabase(api, t.id));
    if (t.kind === "database") { await tryDb(); continue; }
    try { out.pages.push(await readPage(api, t.id)); }
    catch (e) { if (t.kind || !(e instanceof NotionError) || e.status !== 400) throw e; await tryDb(); }
  }
  return out;
}

// ---- write ----
const COLORS = new Set(["default", "gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"]);
const color = (c: unknown) => (typeof c === "string" && (COLORS.has(c) || /_background$/.test(c) && COLORS.has(c.replace(/_background$/, ""))) ? c : "default");
const chunks = (s: string) => (s.length <= 2000 ? [s] : s.match(/[\s\S]{1,2000}/g)!);
/** Rich text as Notion accepts it on write: no plain_text/href, mentions become their text, long text split at 2000. */
export function cleanRich(rt: RichText | undefined): unknown[] {
  const out: unknown[] = [];
  for (const r of rt ?? []) {
    const ann = r.annotations ? { annotations: { ...r.annotations, color: color(r.annotations.color) } } : {};
    if (r.type === "equation") out.push({ type: "equation", equation: { expression: r.equation.expression }, ...ann });
    else if (r.type === "mention") for (const c of chunks(r.plain_text ?? "")) out.push({ type: "text", text: { content: c, link: r.href ? { url: r.href } : null }, ...ann });
    else for (const c of chunks(r.text.content)) out.push({ type: "text", text: { content: c, link: r.text.link ? { url: r.text.link.url } : null }, ...ann });
  }
  return out;
}
const RICH_KEYS = ["rich_text", "caption"];
const SIMPLE = new Set(["paragraph", "heading_1", "heading_2", "heading_3", "bulleted_list_item", "numbered_list_item", "to_do", "toggle", "quote", "callout", "code", "equation", "divider", "bookmark", "embed", "table", "table_row", "column_list", "column", "image", "video", "pdf", "file", "audio", "breadcrumb", "table_of_contents"]);
const MEDIA = new Set(["image", "video", "pdf", "file", "audio"]);

/** One block as the API takes it, without its children; null (and why) when Notion can't create it. */
export function cleanBlock(b: Block, skipped: string[]): Record<string, unknown> | null {
  const t = b.type, p = (b as any)[t];
  if (!SIMPLE.has(t)) { skipped.push(`${t} block (Notion can't create it through the API)`); return null; }
  if (MEDIA.has(t) && p?.type !== "external") { skipped.push(`${t} hosted by Notion (only a link can be created)`); return null; }
  const o: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(p ?? {})) {
    if (k === "children") continue;
    if (RICH_KEYS.includes(k)) o[k] = cleanRich(v as RichText);
    else if (k === "color") o[k] = color(v);
    else if (k === "icon" && (v as any)?.type !== "emoji" && (v as any)?.type !== "external") continue;
    else if (k === "cells") o[k] = (v as RichText[]).map(cleanRich);
    else if (t === "equation" || k !== "type" || MEDIA.has(t)) o[k] = v;
  }
  if (MEDIA.has(t)) { delete o.file; }
  return { object: "block", type: t, [t]: o };
}
const inlineKids = new Set(["column_list", "column", "table"]); // Notion wants these created with their first children

function inline(b: Block, skipped: string[], depth = 0): Record<string, unknown> | null {
  const c = cleanBlock(b, skipped);
  if (!c) return null;
  if (inlineKids.has(b.type) && b.children?.length && depth < 2) (c[b.type] as any).children = b.children.map((k) => inline(k, skipped, depth + 1)).filter(Boolean);
  return c;
}

export type ExportState = { ids: Record<string, string>; done: string[] };
export type Created = { kind: "page" | "database"; id: string; title: string; url?: string };
export type ExportResult = { root: Created; created: Created[]; skipped: string[]; state: ExportState };
export type ExportOptions = {
  /** Where the new pages go: a page the token can see. Existing pages are never changed. */
  parent: string; title?: string; state?: ExportState;
  /** Called after every step with the state to save (resume later) and each page/database as it is made. */
  onState?: (s: ExportState) => void | Promise<void>; onCreate?: (c: Created) => void | Promise<void>;
};
const emptyState = (): ExportState => ({ ids: {}, done: [] });
const richOf = (s: string) => [{ type: "text", text: { content: s } }];
const titleRich = (p: Page): RichText => (Object.values(p.properties).find((v) => v.type === "title") as any)?.title;
const titleOf = (p: Page) => plainTitle(titleRich(p)) || "Untitled";

/** Database properties Notion can create on its own (status becomes select; people and rollups of others come in a second pass). */
function baseSchema(db: Database): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, p] of Object.entries(db.properties) as [string, PropertySchema][]) {
    const t = p.type, v = (p as any)[t];
    if (t === "relation" || t === "rollup" || t === "formula") continue;
    if (t === "status") out[name] = { select: { options: (v.options ?? []).map((o: any) => ({ name: o.name, color: color(o.color) })) } };
    else if (t === "select" || t === "multi_select") out[name] = { [t]: { options: (v.options ?? []).map((o: any) => ({ name: o.name, color: color(o.color) })) } };
    else if (t === "number") out[name] = { number: { format: v.format ?? "number" } };
    else out[name] = { [t]: {} };
  }
  return out;
}

/** A row's property values as Notion accepts them on create. Values Notion computes or only it can name (people, formula, rollup, created/edited) are left out. */
function writeValues(db: Database, row: Page): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, v] of Object.entries(row.properties) as [string, PropertyValue][]) {
    const s = db.properties[name]?.type;
    if (!s) continue;
    switch (v.type) {
      case "title": out[name] = { title: cleanRich(v.title) }; break;
      case "rich_text": out[name] = { rich_text: cleanRich(v.rich_text) }; break;
      case "number": case "checkbox": case "url": case "email": case "phone_number": out[name] = { [v.type]: (v as any)[v.type] }; break;
      case "select": out[name] = { select: v.select ? { name: v.select.name } : null }; break;
      case "status": out[name] = { select: v.status ? { name: v.status.name } : null }; break;
      case "multi_select": out[name] = { multi_select: v.multi_select.map((o) => ({ name: o.name })) }; break;
      case "date": out[name] = { date: v.date }; break;
      case "files": out[name] = { files: v.files.filter((f) => f.type === "external").map((f) => ({ name: f.name ?? "file", type: "external", external: { url: (f as any).external.url } })) }; break;
      default: break;
    }
  }
  return out;
}

/** One export under way: what a saved state already has, and how each step is noted. */
function exportRun(api: NotionApi, o: ExportOptions) {
  const state: ExportState = o.state ? { ids: { ...o.state.ids }, done: [...o.state.done] } : emptyState();
  const created: Created[] = [], skipped: string[] = [];
  const has = (k: string) => state.done.includes(k);
  const save = async (k: string) => { if (!has(k)) state.done.push(k); await o.onState?.(state); };
  /** A page or database is made once: a resumed export skips what it has. */
  const make = async (key: string, kind: Created["kind"], title: string, path: string, body: () => Record<string, unknown>) => {
    if (has(`made:${key}`)) return;
    const r = await api.req<any>("POST", path, body());
    const c: Created = { kind, id: r.id, title, url: r.url };
    state.ids[key] = c.id; created.push(c); await o.onCreate?.(c); await save(`made:${key}`);
  };
  const appendBlocks = async (parentId: string, blocks: Block[], key: string) => { // `key`: where these blocks are in their page; the ids of each hundred are noted as it is sent, after a mark of what and where that was: a resumed export sends none twice, and one changed since is sent as it is now
    for (let i = 0; i < blocks.length; i += 100) {
      const at = `${key}:${i}`, slice = blocks.slice(i, i + 100), pairs = slice.map((b) => [b, inline(b, skipped)] as const).filter(([, c]) => c);
      if (!pairs.length) continue;
      const children = pairs.map(([, c]) => c), sum = fnvHex4(JSON.stringify([parentId, children]));
      if (state.ids[at]?.split(" ")[0] !== sum) {
        const r = await api.req<{ results: { id: string }[] }>("PATCH", `/blocks/${parentId}/children`, { children });
        state.ids[at] = [sum, ...r.results.map((x) => x.id)].join(" ");
        if (blocks.length > 100 || key.includes("/") || slice.some((b) => b.children?.length)) await o.onState?.(state); // more is to come before the page is done
      }
      const made = state.ids[at].split(" ").slice(1);
      for (let j = 0; j < pairs.length; j++) await under(made[j], pairs[j][0], `${at}/${j}`);
    }
  };
  /** What is inside a made block: appended, or for columns (made with their first two levels) looked for further in. */
  const under = async (id: string, b: Block, key: string): Promise<void> => {
    if (!b.children?.length) return;
    if (!inlineKids.has(b.type)) return appendBlocks(id, b.children, key);
    if (![...walk(b.children)].some((k) => !inlineKids.has(k.type) && k.children?.length)) return;
    const made = await all<{ id: string }>(api, "GET", `/blocks/${id}/children`), kept = b.children.filter((k) => cleanBlock(k, []));
    for (let j = 0; j < kept.length; j++) if (made[j]) await under(made[j].id, kept[j], `${key}/${j}`);
  };
  /** The blocks under a page made under `key`, once. */
  const fill = async (key: string, children: Block[] | undefined) => {
    if (!children?.length || has(`blocks:${key}`)) return;
    await appendBlocks(state.ids[key], children, `sent:${key}`);
    for (const k of Object.keys(state.ids)) if (k.startsWith(`sent:${key}:`)) delete state.ids[k];
    await save(`blocks:${key}`);
  };
  return { api, state, created, skipped, has, save, make, fill };
}
type Run = ReturnType<typeof exportRun>;

/** The relations of a database, or (after all relations exist) its rollups and formulas, which name them. */
function schemaProps(pass: "relation" | "calc", db: Database, ids: Record<string, string>, skipped: string[]): Record<string, unknown> {
  const props: Record<string, unknown> = {};
  for (const [name, p] of Object.entries(db.properties) as [string, PropertySchema][]) {
    if (pass === "relation" && p.type === "relation") { const to = ids[`db:${p.relation.database_id}`]; if (to) props[name] = { relation: { database_id: to, type: "single_property", single_property: {} } }; else skipped.push(`relation ${name} (its database is not in this export)`); }
    if (pass === "calc" && p.type === "rollup") props[name] = { rollup: { relation_property_name: p.rollup.relation_property_name, rollup_property_name: p.rollup.rollup_property_name, function: p.rollup.function } };
    if (pass === "calc" && p.type === "formula") props[name] = { formula: { expression: p.formula.expression } };
  }
  return props;
}

/** A row's relation values, pointing at the new pages; rows that aren't in the export are left out. */
function relationValues(db: Database, row: Page, ids: Record<string, string>, pageIds: Map<string, string>): Record<string, unknown> {
  const props: Record<string, unknown> = {};
  for (const [name, v] of Object.entries(row.properties)) {
    if (v.type !== "relation" || db.properties[name]?.type !== "relation" || !ids[`db:${(db.properties[name] as any).relation.database_id}`]) continue;
    const to = v.relation.map((r) => pageIds.get(r.id)).filter(Boolean);
    if (to.length) props[name] = { relation: to.map((id) => ({ id })) };
  }
  return props;
}

async function addSchema(run: Run, pass: "relation" | "calc", db: Database) {
  const k = `schema:${pass}:${db.id}`;
  if (run.has(k)) return;
  for (const [name, def] of Object.entries(schemaProps(pass, db, run.state.ids, run.skipped))) try { await run.api.req("PATCH", `/databases/${run.state.ids[`db:${db.id}`]}`, { properties: { [name]: def } }); } catch (e) { run.skipped.push(`property ${name} of ${plainTitle(db.title)}: ${(e as Error).message}`); }
  await run.save(k);
}

async function writeRow(run: Run, db: Database, row: Page) {
  const key = `row:${row.id}`;
  await run.make(key, "page", titleOf(row), "/pages", () => ({ parent: { type: "database_id", database_id: run.state.ids[`db:${db.id}`] }, properties: writeValues(db, row), ...(row.icon?.type === "emoji" ? { icon: row.icon } : {}), ...(row.cover?.type === "external" ? { cover: { type: "external", external: { url: row.cover.external.url } } } : {}) }));
  await run.fill(key, row.children);
}

async function linkRow(run: Run, db: Database, row: Page, pageIds: Map<string, string>) {
  const k = `rel:${row.id}`;
  if (run.has(k)) return;
  const props = relationValues(db, row, run.state.ids, pageIds);
  if (Object.keys(props).length) await run.api.req("PATCH", `/pages/${run.state.ids[`row:${row.id}`]}`, { properties: props });
  await run.save(k);
}

/** Writes an export into the person's workspace as NEW pages under `parent`; resumable via `state`. Never edits or replaces an existing page. */
export async function exportToNotion(api: NotionApi, x: NotionExport, o: ExportOptions): Promise<ExportResult> {
  const run = exportRun(api, o), { state, created, skipped } = run;
  await run.make("root", "page", o.title ?? "Imported from Utopia", "/pages", () => ({ parent: { type: "page_id", page_id: o.parent }, properties: { title: { title: richOf(o.title ?? `Imported from Utopia ${utcDay()}`) } } }));
  const root = created[0] ?? { kind: "page" as const, id: state.ids.root, title: o.title ?? "" };
  const rootId = state.ids.root;

  // 1. databases with the properties Notion can create alone
  for (const { database: db } of x.databases) await run.make(`db:${db.id}`, "database", plainTitle(db.title) || "Untitled", "/databases", () => ({ parent: { type: "page_id", page_id: rootId }, title: db.title.length ? cleanRich(db.title) : richOf("Untitled"), ...(db.icon?.type === "emoji" ? { icon: db.icon } : {}), properties: baseSchema(db) }));
  // 2. relations, then rollups and formulas
  for (const pass of ["relation", "calc"] as const) for (const { database: db } of x.databases) await addSchema(run, pass, db);
  // 3. rows (+ blocks)
  const rows = x.databases.flatMap(({ database: db, rows }) => rows.map((row) => ({ db, row }))), pageIds = new Map<string, string>();
  for (const { db, row } of rows) { await writeRow(run, db, row); pageIds.set(row.id, state.ids[`row:${row.id}`]); }
  // 4. relation values, now that every row has its new id
  for (const { db, row } of rows) await linkRow(run, db, row, pageIds);
  // 5. loose pages
  for (const p of x.pages) {
    const key = `page:${p.id}`;
    await run.make(key, "page", titleOf(p), "/pages", () => ({ parent: { type: "page_id", page_id: rootId }, properties: { title: { title: cleanRich(titleRich(p)) } }, ...(p.icon?.type === "emoji" ? { icon: p.icon } : {}) }));
    await run.fill(key, p.children);
  }
  return { root: { ...root, id: rootId, url: created.find((c) => c.id === rootId)?.url }, created, skipped: [...new Set(skipped)], state };
}

// ---- any Utopia app -> Notion JSON ----
const hex = fnvHex4;
const uuid = (s: string) => { const h = hex(s); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`; };
const rt = (s: string): RichText => [{ type: "text", text: { content: s, link: null }, annotations: { bold: false, italic: false, strikethrough: false, underline: false, code: false, color: "default" }, plain_text: s, href: null }];
type JS = { type?: string; format?: string; enum?: unknown[]; items?: JS; properties?: Record<string, JS> };

/** A Utopia app as Notion API JSON, where it maps: a Notion-born app returns its stored objects verbatim; any other app's lists of records (data schema arrays of objects) become databases with typed properties. */
export function appsToNotionJson(apps: UtopiaApp[] | Record<string, any>[], data: (app: any) => Record<string, unknown> = () => ({})): NotionExport {
  const out: NotionExport = { databases: [], pages: [] };
  for (const app of apps as any[]) {
    if (app.utopia?.notion) { const x = appsToNotion([app], data); out.databases.push(...x.databases); out.pages.push(...x.pages); continue; }
    const props = (app.utopia?.data?.schema?.properties ?? {}) as Record<string, JS>, d = data(app);
    for (const [list, js] of Object.entries(props)) {
      if (js.type !== "array" || js.items?.type !== "object" || !js.items.properties) continue;
      const fields = Object.entries(js.items.properties), titleKey = fields.find(([k, f]) => f.type === "string" && /^(name|title)$/i.test(k))?.[0] ?? fields.find(([, f]) => f.type === "string" && !f.format)?.[0] ?? fields[0]?.[0];
      const dbId = uuid(`${app.utopia.id}/${list}`), properties: Record<string, PropertySchema> = {};
      const rowsIn = (Array.isArray(d[list]) ? d[list] : []) as Record<string, any>[];
      for (const [k, f] of fields) {
        const id = uuid(`${dbId}/${k}`.slice(0, 200)), base = { id, name: k };
        const multi = f.type === "array" && f.items?.type === "string";
        properties[k] = (k === titleKey ? { ...base, type: "title", title: {} }
          : f.enum ? { ...base, type: "select", select: { options: (f.enum as string[]).map((n) => ({ name: String(n) })) } }
          : multi ? { ...base, type: "multi_select", multi_select: { options: [...new Set(rowsIn.flatMap((r) => (Array.isArray(r[k]) ? r[k] : [])))].map((n) => ({ name: String(n) })) } }
          : f.type === "number" || f.type === "integer" ? { ...base, type: "number", number: { format: "number" } }
          : f.type === "boolean" ? { ...base, type: "checkbox", checkbox: {} }
          : f.format === "date" || f.format === "date-time" ? { ...base, type: "date", date: {} }
          : f.format === "uri" || f.format === "url" ? { ...base, type: "url", url: {} }
          : f.format === "email" ? { ...base, type: "email", email: {} }
          : { ...base, type: "rich_text", rich_text: {} }) as PropertySchema;
      }
      const database: Database = { object: "database", id: dbId, title: rt(`${app.name ?? "App"}: ${list}`), properties };
      const rows: Page[] = rowsIn.map((r, i) => {
        const pv: Record<string, PropertyValue> = {};
        for (const [k, p] of Object.entries(properties)) {
          const v = r[k], base = { id: p.id };
          if (p.type === "title") pv[k] = { ...base, type: "title", title: rt(String(v ?? "")) };
          else if (p.type === "select") pv[k] = { ...base, type: "select", select: v == null || v === "" ? null : { name: String(v) } };
          else if (p.type === "multi_select") pv[k] = { ...base, type: "multi_select", multi_select: (Array.isArray(v) ? v : []).map((n) => ({ name: String(n) })) };
          else if (p.type === "number") pv[k] = { ...base, type: "number", number: typeof v === "number" ? v : null };
          else if (p.type === "checkbox") pv[k] = { ...base, type: "checkbox", checkbox: !!v };
          else if (p.type === "date") pv[k] = { ...base, type: "date", date: v ? { start: String(v), end: null, time_zone: null } : null };
          else if (p.type === "url" || p.type === "email") pv[k] = { ...base, type: p.type, [p.type]: v ? String(v) : null } as PropertyValue;
          else pv[k] = { ...base, type: "rich_text", rich_text: v == null ? [] : rt(typeof v === "object" ? JSON.stringify(v) : String(v)) };
        }
        return { object: "page", id: uuid(`${dbId}/row/${r.id ?? i}`), parent: { type: "database_id", database_id: dbId }, properties: pv };
      });
      out.databases.push({ database, rows });
    }
  }
  return out;
}
