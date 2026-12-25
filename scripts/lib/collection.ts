// The one collection pattern (ADR 0040), as a pure transform: a List whose template is one item of texts, an icon and event buttons becomes
// `List` with `item`, `primary` and `actions`. Used by scripts/collection-migrate.mts (the catalog's files) and scripts/lib/play.ts (generated apps).
export type C = Record<string, unknown> & { id: string; component: string };

export const rel = (v: unknown) => { const p = (v as { "@path"?: unknown } | null)?.["@path"]; return typeof p === "string" && !p.startsWith("/") ? p : null; };

/** Every components array in an app file (each screen's), found by shape. */
export function arrays(o: unknown, out: C[][] = []): C[][] {
  if (Array.isArray(o)) { if (o.length && o.every((x) => x && typeof x === "object" && typeof (x as C).id === "string" && typeof (x as C).component === "string")) out.push(o as C[]); else o.forEach((x) => arrays(x, out)); }
  else if (o && typeof o === "object") Object.values(o).forEach((x) => arrays(x, out));
  return out;
}

/** System screens write their lists as a Column of cards, which looks like a banner to a script: these are the lists, by file and id. */
const SYSTEM_LISTS: Record<string, string[]> = { games: ["list"], removed: ["items"], history: ["kept"], conflicts: ["open", "done"], inbox: ["conflicts", "notes"] };
const CONTROLS = new Set(["Button", "TextField", "CheckBox", "ChoicePicker", "Slider", "DateTimeInput"]);
type Label = string | { "@path": string };
type Act = { label: Label; action: unknown; danger?: true; quiet: boolean; visible?: unknown; a11y?: unknown };
type Host = { component: string; id: string; [k: string]: unknown };
type Screen = { comps: C[]; byId: Map<string, C>; used: Map<string, number>; report: string[]; name: string };
/** A row template as found: its root, every id in it, and its parts by kind. */
type Tree = { root: C; ids: string[]; texts: C[]; buttons: C[]; others: C[]; parent: Map<string, C>; why: string };
type Item = { item: Record<string, unknown>; drop: Set<string>; tap: boolean };

const refs = (c: C): string[] => ["child", "children"].flatMap((k) => { const v = c[k]; return Array.isArray(v) ? v : typeof v === "string" ? [v] : [(v as { componentId?: string } | undefined)?.componentId]; }).filter((x): x is string => typeof x === "string");
const eventName = (action: unknown) => JSON.stringify((action as { event?: { name?: unknown } } | undefined)?.event?.name);

function readTree({ byId, used }: Screen, root: C): Tree {
  const t: Tree = { root, ids: [], texts: [], buttons: [], others: [], parent: new Map(), why: "" };
  const visit = (id: string, up?: C) => {
    const c = byId.get(id);
    if (!c) return void (t.why ||= `missing ${id}`);
    if (t.ids.includes(id)) return;
    t.ids.push(id);
    if (up) t.parent.set(id, up);
    if (id !== root.id && (used.get(id) ?? 0) > 1) t.why ||= `${id} is used elsewhere`;
    if (c.component === "Text") return void t.texts.push(c);
    if (c.component === "Button") t.buttons.push(c);
    else if (!["Card", "Row", "Column"].includes(c.component)) t.others.push(c);
    refs(c).forEach((k) => visit(k, c));
  };
  visit(root.id);
  return t;
}

/** A fixed label, or one read from the item. */
function labelOf({ byId }: Screen, b: C): Label | undefined {
  const t = byId.get(String(b.child));
  return t?.component === "Text" && (typeof t.text === "string" || rel(t.text)) ? (t.text as Label) : undefined;
}
const conditional = ({ parent }: Tree, b: C) => { const p = parent.get(b.id); return !!p && !Array.isArray(p.children) && typeof p.children === "object"; };
/** The button's own condition and every container's above it: an action is never shown to someone its button wasn't. */
function shownWhen({ parent }: Tree, b: C): unknown {
  const v: unknown[] = [];
  for (let c: C | undefined = b; c; c = parent.get(c.id)) if (c.visible !== undefined) v.push(c.visible);
  return v.length > 1 ? { "@call": "and", args: { values: v } } : v[0];
}
/** Buttons with a fixed label and an event, not inside a conditional part, become the row's actions. */
const actionButtons = (s: Screen, t: Tree) => t.buttons.filter((b) => labelOf(s, b) !== undefined && (b.action as { event?: unknown } | undefined)?.event && !conditional(t, b));
const actOf = (s: Screen, t: Tree, b: C): Act => ({ label: labelOf(s, b)!, action: b.action, danger: b.variant === "danger" || undefined, quiet: b.variant === "borderless", visible: shownWhen(t, b), a11y: (b["@accessibility"] as { label?: unknown } | undefined)?.label });
const clean = (a: Act) => ({ label: a.label, action: a.action, ...(a.danger && { danger: true }), ...(a.visible !== undefined && { visible: a.visible }), ...(a.a11y !== undefined && { a11y: a.a11y }) });
/** What leaves the template: the action buttons, and a conditional lone button running the same event as one of them (Continue beside Play). */
function leaving(t: Tree, moved: C[], acts: Act[]): Set<string> {
  const gone = new Set(moved.flatMap((b) => [b.id, String(b.child)]));
  for (const b of t.buttons) if (conditional(t, b) && acts.some((a) => eventName(a.action) === eventName(b.action))) { gone.add(b.id); gone.add(String(b.child)); gone.add(t.parent.get(b.id)!.id); }
  return gone;
}

const isPlain = (t: Tree, gone: Set<string>) => t.texts.filter((x) => !gone.has(x.id)).every((x) => rel(x.text)) && !t.buttons.some((b) => !gone.has(b.id)) && t.others.every((o) => ["Avatar", "Icon", "Glyph", "Divider"].includes(o.component));
/** A row of texts and a picture: named fields; null when no text is read from the item. */
function fieldsItem(t: Tree, gone: Set<string>): Item | null {
  const tx = t.texts.filter((x) => !gone.has(x.id)).map((x) => ({ path: rel(x.text)!, caption: x.variant === "caption" }));
  if (!tx.length) return null;
  const av = t.others.find((o) => o.component === "Avatar" || o.component === "Icon"), [title, ...more] = tx, sub = more.find((x) => x.caption), meta = more.filter((x) => x !== sub).map((x) => x.path);
  const item = { title: title.path, ...(sub && { sub: sub.path }), ...(av && rel(av.icon) && { icon: rel(av.icon) }), ...(av && rel(av.color) && { color: rel(av.color) }), ...(meta.length && { meta }) };
  return { item, drop: new Set(t.ids), tap: true };
}
/** Take the leaving parts out of the template, and the rows they leave empty. */
function prune({ comps }: Screen, t: Tree, gone: Set<string>): void {
  const mine = (c: C) => t.ids.includes(c.id) && Array.isArray(c.children);
  for (const c of comps) if (mine(c)) c.children = (c.children as string[]).filter((k) => !gone.has(k));
  for (const c of [...comps].reverse()) if (mine(c) && ["Row", "Column"].includes(c.component) && !(c.children as string[]).length && c.id !== t.root.id) {
    gone.add(c.id);
    const p = t.parent.get(c.id);
    if (p && Array.isArray(p.children)) p.children = (p.children as string[]).filter((k) => k !== c.id);
  }
}
/** The item's own content stays as the view; a Card's frame is the row's now. */
function viewItem(s: Screen, t: Tree, gone: Set<string>): Item {
  prune(s, t, gone);
  const card = t.root.component === "Card";
  const drop = new Set([...gone, ...(card ? [t.root.id] : [])]);
  return { item: { view: card ? String(t.root.child) : t.root.id }, drop, tap: !t.ids.some((id) => !drop.has(id) && CONTROLS.has(s.byId.get(id)?.component ?? "")) };
}

type Done = Map<string, Record<string, unknown>>;
/** A List is a list; a Column over a path is often a 0-or-1 block (a banner, a prompt). Returns its template, if `host` is a list still to move. */
function templateOf(host: Host, named: string[]): { componentId: string; path: string } | undefined {
  if ((host.component !== "List" && !named.includes(host.id)) || host.direction === "horizontal" || host.item) return undefined;
  const tpl = host.children as { componentId?: string; path?: string } | undefined;
  return tpl && !Array.isArray(tpl) && typeof tpl === "object" && tpl.componentId && typeof tpl.path === "string" ? (tpl as { componentId: string; path: string }) : undefined;
}
/** The List's own props. A destructive button is never the row's tap: it waits in the menu, which asks first. */
function listFields({ item, tap }: Item, acts: Act[]): Record<string, unknown> {
  const primary = acts.find((a) => !a.quiet && !a.danger), rest = acts.filter((a) => a !== primary);
  return { item, ...(primary && { primary: clean(primary) }), ...(rest.length && { actions: rest.map(clean) }), ...(!tap && { tap: false }) };
}
/** Move one list to the collection pattern; false when its template can't be. */
function convertList(s: Screen, host: Host, tpl: { componentId: string; path: string }, done: Done): boolean {
  const { comps, byId, report, name } = s, skip = (why: string) => { report.push(`skip ${name} ${host.id}: ${why}`); return false; };
  const again = done.get(tpl.componentId); // a row template shared by several lists: converted once, and each list gets the same item and actions
  if (again) { Object.assign(host, { component: "List", children: { path: tpl.path }, ...structuredClone(again) }); report.push(`move ${name} ${host.id}: shares ${tpl.componentId}`); return true; }
  const root = byId.get(tpl.componentId);
  if (!root || !["Card", "Row", "Column"].includes(root.component)) return skip(`its item is a ${root?.component ?? "missing component"}`);
  const t = readTree(s, root);
  if (t.why) return skip(t.why);
  const moved = actionButtons(s, t), acts = moved.map((b) => actOf(s, t, b));
  const gone = leaving(t, moved, acts), plain = isPlain(t, gone);
  const made = plain ? fieldsItem(t, gone) : viewItem(s, t, gone);
  if (!made) return skip("no text read from the item");
  const fields = listFields(made, acts);
  done.set(tpl.componentId, structuredClone(fields));
  Object.assign(host, { component: "List", children: { path: tpl.path }, ...fields });
  for (let k = comps.length - 1; k >= 0; k--) if (made.drop.has(comps[k].id)) comps.splice(k, 1);
  report.push(`move ${name} ${host.id}: ${plain ? "fields" : `view ${String(made.item.view)}`}; ${acts.length} action(s)${made.tap ? "" : ", own controls"}`);
  return true;
}

export function convert(comps: C[], report: string[], name: string): number {
  const named = SYSTEM_LISTS[/apps\/system\/([^/.]+)\.utopia\.json$/.exec(name)?.[1] ?? ""] ?? [];
  const used = new Map<string, number>(), done: Done = new Map();
  for (const c of comps) for (const id of refs(c)) used.set(id, (used.get(id) ?? 0) + 1);
  const screen: Screen = { comps, byId: new Map(comps.map((c) => [c.id, c])), used, report, name };
  let n = 0;
  for (const host of [...comps]) {
    const tpl = templateOf(host, named);
    if (tpl && convertList(screen, host, tpl, done)) n++;
  }
  return n;
}

/** Every list in an app moved to the collection pattern, in place. */
export const collections = <T>(app: T): T => (arrays(app).forEach((comps) => convert(comps, [], "")), app);
