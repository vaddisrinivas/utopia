// Things 3 → task rows. Things has no export file of its own; what people hold is JSON in the shape of its URL scheme (`things:///json?data=…`: to-dos, projects, headings with `attributes`, checklist items) or a flat dump with `uuid`, `status`, `deadline`, `project`, `area` (things.py, shortcuts).
// Both read here, and so does a pasted `things:///json?data=` link. To-dos become rows (title, notes, due = deadline, scheduled = when, done, labels, project, area, heading, checklist); projects and areas are rows too (kind: project, area) so none of the file is lost. Whatever else a record says stays in `$raw`.
import type { ImportRow } from "./formats";

type Node = Record<string, unknown>;
const str = (v: unknown) => (v == null ? "" : String(v));
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : v == null || v === "" ? [] : [v]);
const obj = (v: unknown): Node => (v && typeof v === "object" && !Array.isArray(v) ? (v as Node) : {});
const pick = (a: Node, ...keys: string[]) => keys.map((k) => a[k]).find((v) => v != null && v !== "");
type Ctx = { project?: string; area?: string; heading?: string };

function row(o: Node, ctx: Ctx): ImportRow | null {
  const a = { ...o, ...obj(o.attributes) }, type = str(o.type).toLowerCase().replace("todo", "to-do");
  const title = str(pick(a, "title", "name")).trim();
  if (!title) return null;
  const id = pick(a, "uuid", "id", "identifier"), created = str(pick(a, "creation-date", "creationDate", "created", "creation_date")), done = str(pick(a, "completion-date", "completionDate", "stop_date", "completed_at"));
  const status = str(a.status).toLowerCase(), completed = a.completed === true || status === "completed" || (!!done && status !== "canceled" && a.canceled !== true);
  const tags = typeof a.tags === "string" ? a.tags.split(/\s*,\s*/) : arr(a.tags).map((t) => str(obj(t).title ?? obj(t).name ?? t));
  const checklist = arr(pick(a, "checklist-items", "checklist", "checklistItems")).map((c) => { const x = obj(obj(c).attributes ?? c); return { title: str(x.title ?? c), done: x.completed === true || str(x.status).toLowerCase() === "completed" }; });
  const project = str(pick(a, "project_title", "project", "list", "list-title")) || ctx.project, area = str(pick(a, "area_title", "area", "area-title")) || ctx.area;
  const r: ImportRow = { externalId: id != null ? str(id) : `${type}-${title}-${created}`, kind: type === "project" ? "project" : type === "area" ? "area" : "todo", title, done: completed };
  const set = (k: string, v: unknown) => { if (v != null && v !== "" && !(Array.isArray(v) && !v.length)) r[k] = v; };
  set("notes", pick(a, "notes", "note"));
  set("due", pick(a, "deadline", "due", "due_date"));
  set("scheduled", pick(a, "when", "start_date", "scheduled"));
  set("labels", tags.filter(Boolean));
  set("project", type === "project" ? undefined : project);
  set("area", type === "area" ? undefined : area);
  set("heading", ctx.heading);
  set("checklist", checklist);
  set("created", created);
  set("completed", completed ? done : "");
  if (status === "canceled" || status === "cancelled" || a.canceled === true) r.canceled = true;
  const { items: _i, attributes, ...rest } = o, { items: _j, ...attrs } = obj(attributes); // children are rows of their own
  r.$raw = { ...rest, ...(attributes ? { attributes: attrs } : {}) };
  return r;
}

function walk(list: unknown[], ctx: Ctx, out: ImportRow[]) {
  let heading = ctx.heading;
  for (const raw of list) {
    const o = obj(raw), a = { ...o, ...obj(o.attributes) }, type = str(o.type).toLowerCase(), kids = arr(o.items ?? a.items ?? a["to-dos"] ?? a.todos);
    if (type === "heading") { heading = str(a.title); continue; }
    const r = row(o, { ...ctx, heading });
    if (r) out.push(r);
    if (kids.length) walk(kids, type === "project" ? { ...ctx, project: str(a.title) } : type === "area" ? { ...ctx, area: str(a.title) } : ctx, out);
  }
}

/** A Things JSON export (array, or an object with areas, projects and to-dos) or a `things:///json?data=` link. */
export function parseThings(text: string): ImportRow[] {
  let s = text.replace(/^﻿/, "").trim();
  const link = /^things:\/\/\/(?:add-)?json\?(.*)$/is.exec(s);
  if (link) s = decodeURIComponent(new URLSearchParams(link[1]).get("data") ?? "");
  const root: unknown = JSON.parse(s), o = obj(root), out: ImportRow[] = [];
  if (Array.isArray(root)) walk(root, {}, out);
  else {
    const typed = (k: string, t: string) => arr(o[k]).map((x) => ({ type: t, ...obj(x) }));
    if (o.areas || o.projects || o.todos || o["to-dos"] || o.tasks) { walk(typed("areas", "area"), {}, out); walk(typed("projects", "project"), {}, out); walk([...typed("todos", "to-do"), ...typed("to-dos", "to-do"), ...typed("tasks", "to-do")], {}, out); }
    else walk(arr(o.items), {}, out);
  }
  return out;
}
