// Moves repeated item templates to the one collection pattern (ADR 0040): `npx tsx scripts/collection-migrate.mts [--write] [files…]` (default: apps/**/*.utopia.json).
// A List whose template (`children: {componentId, path}`) is one item made of texts read from the item, an optional icon, and buttons that run an event
// becomes `List` with `item` (title, sub, icon, meta), `primary` (the first button that isn't borderless) and `actions` (the others). Anything else is left alone and
// reported with the reason. Deterministic: the same input always gives the same output; the file keeps its style (scripts/spec-migrate.mts's writer).
import { readFileSync, writeFileSync } from "node:fs";
import { globSync } from "node:fs";
import compact from "json-stringify-pretty-compact";
import { execFileSync } from "node:child_process";
import { apply, diff, type Preset } from "../src/utopia/presets";

type C = Record<string, unknown> & { id: string; component: string };
const write = process.argv.includes("--write"), files = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const list = files.length ? files : globSync("apps/**/*.utopia.json");
const rel = (v: unknown) => { const p = (v as { "@path"?: unknown } | null)?.["@path"]; return typeof p === "string" && !p.startsWith("/") ? p : null; };

/** Every components array in an app file (each screen's), found by shape. */
function arrays(o: unknown, out: C[][] = []): C[][] {
  if (Array.isArray(o)) { if (o.length && o.every((x) => x && typeof x === "object" && typeof (x as C).id === "string" && typeof (x as C).component === "string")) out.push(o as C[]); else o.forEach((x) => arrays(x, out)); }
  else if (o && typeof o === "object") Object.values(o).forEach((x) => arrays(x, out));
  return out;
}

/** System screens write their lists as a Column of cards, which looks like a banner to a script: these are the lists, by file and id. */
const SYSTEM_LISTS: Record<string, string[]> = { games: ["list"], removed: ["items"], history: ["kept"], conflicts: ["open", "done"], inbox: ["conflicts", "notes"] };
const CONTROLS = new Set(["Button", "TextField", "CheckBox", "ChoicePicker", "Slider", "DateTimeInput"]);
function convert(comps: C[], report: string[], name: string): number {
  const named = SYSTEM_LISTS[/apps\/system\/([^/.]+)\.utopia\.json$/.exec(name)?.[1] ?? ""] ?? [];
  const byId = new Map(comps.map((c) => [c.id, c])), used = new Map<string, number>();
  const refs = (c: C): string[] => ["child", "children"].flatMap((k) => { const v = c[k]; return Array.isArray(v) ? v : typeof v === "string" ? [v] : [(v as { componentId?: string } | undefined)?.componentId]; }).filter((x): x is string => typeof x === "string");
  for (const c of comps) for (const id of refs(c)) used.set(id, (used.get(id) ?? 0) + 1);
  let n = 0;
  const done = new Map<string, Record<string, unknown>>(); // a row template shared by several lists: converted once, and each list gets the same item and actions
  for (const host of [...comps]) {
    if ((host.component !== "List" && !named.includes(host.id)) || host.direction === "horizontal" || host.item) continue; // a List is a list; a Column over a path is often a 0-or-1 block (a banner, a prompt)
    const tpl = host.children as { componentId?: string; path?: string } | undefined;
    if (!tpl || Array.isArray(tpl) || typeof tpl !== "object" || !tpl.componentId || typeof tpl.path !== "string") continue;
    const again = done.get(tpl.componentId);
    if (again) { Object.assign(host, { component: "List", children: { path: tpl.path }, ...structuredClone(again) }); report.push(`move ${name} ${host.id}: shares ${tpl.componentId}`); n++; continue; }
    const root = byId.get(tpl.componentId);
    if (!root || !["Card", "Row", "Column"].includes(root.component)) { report.push(`skip ${name} ${host.id}: its item is a ${root?.component ?? "missing component"}`); continue; }
    const tree: string[] = [], texts: C[] = [], buttons: C[] = [], others: C[] = [], parent = new Map<string, C>();
    let why = "";
    const visit = (id: string, up?: C) => {
      const c = byId.get(id); if (!c) return void (why ||= `missing ${id}`);
      if (tree.includes(id)) return;
      tree.push(id); if (up) parent.set(id, up);
      if (id !== root.id && (used.get(id) ?? 0) > 1) why ||= `${id} is used elsewhere`;
      if (c.component === "Text") return void texts.push(c);
      if (c.component === "Button") { buttons.push(c); return refs(c).forEach((k) => visit(k, c)); }
      if (!["Card", "Row", "Column"].includes(c.component)) others.push(c);
      refs(c).forEach((k) => visit(k, c));
    };
    visit(root.id);
    if (why) { report.push(`skip ${name} ${host.id}: ${why}`); continue; }
    // buttons with a fixed label and an event, not inside a conditional part, become the row's actions
    const fixed = (b: C) => { const t = byId.get(String(b.child)); return t?.component === "Text" && (typeof t.text === "string" || rel(t.text)) ? (t.text as string | { "@path": string }) : undefined; }; // a fixed label, or one read from the item
    const cond = (b: C) => { const p = parent.get(b.id); return !!p && !Array.isArray(p.children) && typeof p.children === "object"; };
    const out = buttons.filter((b) => fixed(b) !== undefined && (b.action as { event?: unknown } | undefined)?.event && !cond(b));
    const acts = out.map((b) => ({ label: fixed(b)!, action: b.action, danger: b.variant === "danger" || undefined, quiet: b.variant === "borderless" }));
    const primary = acts.find((a) => !a.quiet), rest = acts.filter((a) => a !== primary);
    const clean = (a: (typeof acts)[number]) => ({ label: a.label, action: a.action, ...(a.danger && { danger: true }) });
    const gone = new Set(out.flatMap((b) => [b.id, String(b.child)]));
    // a conditional lone button running the same event as an action is a duplicate (Continue beside Play): it goes too
    for (const b of buttons) if (cond(b) && acts.some((a) => JSON.stringify((a.action as { event: { name: unknown } }).event.name) === JSON.stringify((b.action as { event?: { name?: unknown } } | undefined)?.event?.name))) { const p = parent.get(b.id)!; gone.add(b.id); gone.add(String(b.child)); gone.add(p.id); }
    const plainText = texts.filter((t) => !gone.has(t.id)).every((t) => rel(t.text)), keptButtons = buttons.filter((b) => !gone.has(b.id));
    const plain = plainText && !keptButtons.length && others.every((o) => ["Avatar", "Icon", "Glyph", "Divider"].includes(o.component));
    let item: Record<string, unknown>, drop: Set<string>, tap = true;
    if (plain) {
      const tx = texts.filter((t) => !gone.has(t.id)).map((t) => ({ path: rel(t.text)!, caption: t.variant === "caption" }));
      if (!tx.length) { report.push(`skip ${name} ${host.id}: no text read from the item`); continue; }
      const av = others.find((o) => o.component === "Avatar" || o.component === "Icon"), [title, ...more] = tx, sub = more.find((x) => x.caption), meta = more.filter((x) => x !== sub).map((x) => x.path);
      item = { title: title.path, ...(sub && { sub: sub.path }), ...(av && rel(av.icon) && { icon: rel(av.icon) }), ...(av && rel(av.color) && { color: rel(av.color) }), ...(meta.length && { meta }) };
      drop = new Set(tree);
    } else {
      // the item's own content stays as the view; the extracted buttons (and rows they leave empty) go; a Card's frame is the row's now
      for (const c of comps) if (tree.includes(c.id) && Array.isArray(c.children)) c.children = (c.children as string[]).filter((k) => !gone.has(k));
      for (const c of [...comps].reverse()) if (tree.includes(c.id) && ["Row", "Column"].includes(c.component) && Array.isArray(c.children) && !c.children.length && c.id !== root.id) { gone.add(c.id); const p = parent.get(c.id); if (p && Array.isArray(p.children)) p.children = (p.children as string[]).filter((k) => k !== c.id); }
      const view = root.component === "Card" ? String(root.child) : root.id;
      item = { view };
      drop = new Set([...gone, ...(root.component === "Card" ? [root.id] : [])]);
      tap = !tree.some((id) => !drop.has(id) && CONTROLS.has(byId.get(id)?.component ?? ""));
    }
    const fields = { item, ...(primary && { primary: clean(primary) }), ...(rest.length && { actions: rest.map(clean) }), ...(!tap && { tap: false }) };
    done.set(tpl.componentId, structuredClone(fields));
    Object.assign(host, { component: "List", children: { path: tpl.path }, ...fields });
    for (let k = comps.length - 1; k >= 0; k--) if (drop.has(comps[k].id)) comps.splice(k, 1);
    report.push(`move ${name} ${host.id}: ${plain ? "fields" : `view ${String(item.view)}`}; ${acts.length} action(s)${tap ? "" : ", own controls"}`);
    n++;
  }
  return n;
}

const report: string[] = [];
let moved = 0, changed = 0;
for (const file of list.sort()) {
  const text = readFileSync(file, "utf8"), app = JSON.parse(text) as unknown;
  const n = arrays(app).reduce((m, comps) => m + convert(comps, report, file), 0);
  if (!n) continue;
  moved += n; changed++;
  if (write) {
    const end = text.endsWith("\n") ? "\n" : "", indent = /^\{\n( +)/.exec(text)?.[1].length;
    writeFileSync(file, (!text.trimEnd().includes("\n") ? JSON.stringify(app) : indent && text.trimEnd() === JSON.stringify(JSON.parse(text), null, indent) ? JSON.stringify(app, null, indent) : compact(app, { maxLength: 160 })) + end); // keeps the file's style: one line, indented, or compact
  }
}
// Presets patch their base by position: expand each against its base as it was (HEAD), move its lists the same way, and write the patch against the new base.
const swapped = <T,>(v: T, swap: [string, string][]): T => swap.length ? (JSON.parse(JSON.stringify(v), (_, x) => (typeof x === "string" ? swap.reduce((t, [a, b]) => t.split(a).join(b), x) : x)) as T) : v;
let presets = 0;
for (const file of files.length ? [] : globSync("apps/presets/*.preset.json").sort()) {
  let preset: Preset, was: string; // both as committed: a second run starts from the same place, so it gives the same result
  try { preset = JSON.parse(execFileSync("git", ["show", `HEAD:${file}`], { encoding: "utf8" })) as Preset; was = execFileSync("git", ["show", `HEAD:apps/${preset.extends}.utopia.json`], { encoding: "utf8" }); } catch { continue; }
  const baseFile = `apps/${preset.extends}.utopia.json`;
  const now = readFileSync(baseFile, "utf8");
  if (was === now) continue; // its base didn't change
  const app = apply(swapped(JSON.parse(was), preset.swap ?? []), preset.patch);
  arrays(app).forEach((comps) => convert(comps, [], file));
  const next: Preset = { ...preset, patch: diff(swapped(JSON.parse(now), preset.swap ?? []), app) as Preset["patch"] };
  if (JSON.stringify(apply(swapped(JSON.parse(now), preset.swap ?? []), next.patch)) !== JSON.stringify(app)) { report.push(`skip ${file}: the new patch doesn't rebuild the app`); continue; }
  presets++;
  if (write) writeFileSync(file, JSON.stringify(next) + (readFileSync(file, "utf8").endsWith("\n") ? "\n" : ""));
}
if (presets) report.push(`${presets} preset(s) rewritten against their new base`);
console.log(report.join("\n"));
console.log(`\n${moved} list(s) moved in ${changed} file(s)${write ? "" : " (dry run: --write to save)"}; ${report.filter((r) => r.startsWith("skip")).length} skipped`);
