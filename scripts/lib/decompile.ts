// App → spec: reads a spec-1 package (what a spec-2 file compiles to) and infers the Variant that compose() would need to make
// it again (ADR 0089). Pure. `same()` is the round-trip check: what must stay identical for saved data and permissions.
import type { Field, J, Variant } from "@utopia/ai/family";
import { clone } from "@utopia/util/json";

const TYPES = new Set(["text", "longtext", "number", "choice", "bool", "date"]);
const comps = (p: J, surface: string): J[] => p.messages?.find((m: J) => m.createSurface?.surfaceId === surface)?.createSurface?.components ?? [];

/** The list an app is about: the shared list with most fields. */
export function mainList(p: J): string | undefined {
  const lists = (p.utopia?.lists ?? {}) as Record<string, Record<string, string>>;
  const names = Object.keys(lists).filter((k) => /^[A-Za-z0-9_]+$/.test(k));
  const shared: string[] = p.utopia?.shares ?? [];
  return [...names].sort((a, b) => Number(shared.includes(b)) - Number(shared.includes(a)) || Object.keys(lists[b]).length - Object.keys(lists[a]).length)[0];
}

/** One variant per candidate `with` set is tried by the caller; this gives the core one. Returns a reason string when the app has no list shape to start from. */
export function decompile(p: J, family: string, withParts: string[] = []): Variant | string {
  const u = p.utopia, items = mainList(p);
  if (!items) return "no-list";
  const shape = u.lists[items] as Record<string, string>, seedRows: J[] = p.messages?.[0]?.createSurface?.dataModel?.[items] ?? [];
  const opts = new Map<string, string[]>();
  for (const c of [...comps(p, "add"), ...comps(p, "edit")]) {
    const path = c.value?.["@path"] as string | undefined;
    if (c.component === "ChoicePicker" && path?.startsWith("/draft/") && Array.isArray(c.options)) opts.set(path.slice(7), c.options.map((o: J) => o.value ?? o.label ?? o));
  }
  const fields: Field[] = [];
  for (const [key, type] of Object.entries(shape)) {
    if (key === "id" || !TYPES.has(type)) continue;
    const label = key.replace(/[_-]/g, " ").replace(/^./, (c) => c.toUpperCase());
    const f: Field = { key, label, type: type as Field["type"] };
    if (type === "choice") f.options = opts.get(key) ?? [...new Set(seedRows.map((r) => (Array.isArray(r[key]) ? r[key][0] : r[key])).filter((x) => typeof x === "string" && x))];
    if (type === "choice" && !f.options!.length) return "choice-without-options";
    fields.push(f);
  }
  if (!fields.length) return "no-fields";
  const item = items.replace(/ies$/, "y").replace(/s$/, "");
  return { family, id: u.id, name: p.name, icon: u.icon, color: u.color, ...(u.category ? { category: u.category } : {}), desc: p.description ?? "", item, items, fields, seed: seedRows, ...(withParts.length ? { with: withParts } : {}) };
}

type Lists = Record<string, Record<string, string>>;
/** The names in `had` that `has` lacks, each as "kind:name". */
const lost = (kind: string, had: string[], has: string[]) => had.filter((k) => !has.includes(k)).map((k) => `${kind}:${k}`);
const lostKeys = (kind: string, had: J = {}, has: J = {}) => Object.keys(had).filter((k) => !(k in has)).map((k) => `${kind}:${k}`);
const fieldDiffs = (a: J, b: J) => Object.entries((a.lists ?? {}) as Lists).flatMap(([l, fs]) => Object.entries(fs).filter(([k, t]) => b.lists?.[l]?.[k] !== t).map(([k]) => `field:${l}.${k}`));
const permissionDiffs = (a: J, b: J) => (JSON.stringify([...(a.permissions ?? [])].sort()) !== JSON.stringify([...(b.permissions ?? [])].sort()) ? ["permissions"] : []);
/** A computed path may not be both a value and a parent of other paths (the chart of one app, the chart value of the family). */
function collisions(b: J): string[] {
  const cp = Object.keys(b.computed ?? {});
  return cp.filter((k) => cp.some((o) => o !== k && o.startsWith(`${k}/`))).map((k) => `computed-collision:${k}`);
}
const surfaceIds = (p: J): string[] => (p.messages ?? []).map((m: J) => m.createSurface?.surfaceId);
const startData = (p: J): J => p.messages?.[0]?.createSurface?.dataModel ?? {};
const rowIds = (rows: J[] | undefined) => JSON.stringify((rows ?? []).map((r: J) => r?.id));
/** Saved data and links point at row ids: the seed keeps them. */
function seedDiffs(a: J, da: J, db: J): string[] {
  return Object.keys(da).filter((l) => Array.isArray(da[l]) && rowIds(da[l]) !== rowIds(db[l]) && (db[l] || l in (a.lists ?? {}))).map((l) => `seed-ids:${l}`);
}
const dataDiffs = (da: J, db: J) => Object.keys(da).filter((k) => !["draft", "ui", "view"].includes(k) && !(k in db)).map((k) => `data:${k}`);

/** Why `made` is not the same app as `orig` (empty list = equivalent): same id, lists and field types (the new one may add), seed, permissions, action names, surfaces. */
export function diff(orig: J, made: J): string[] {
  const a = orig.utopia, b = made.utopia, da = startData(orig), db = startData(made);
  return [
    ...(a.id !== b.id ? ["id"] : []),
    ...fieldDiffs(a, b),
    ...permissionDiffs(a, b),
    ...lostKeys("action", a.actions, b.actions),
    ...lost("share", a.shares ?? [], b.shares ?? []),
    ...collisions(b),
    ...lost("host", a.hosts ?? [], b.hosts ?? []),
    ...lostKeys("computed", a.computed, b.computed),
    ...lost("surface", surfaceIds(orig), surfaceIds(made)),
    ...seedDiffs(a, da, db),
    ...dataDiffs(da, db),
  ];
}

/** What a hand-written app has that its family does not make: kept in the spec as data (ADR 0089), laid over the composed app. */
export type Extras = { /** the app's own quick actions (label + one of its actions, optional spoken phrase) replace the family's; [] when it has none */ shortcuts?: { label: string; action: string; phrase?: string }[]; computed?: J; actions?: J; lists?: J; permissions?: string[]; /** permissions the family asks for that the app never had */ dropPermissions?: string[]; /** problems the hand-written app already had (check/lint); the build lets exactly these through */ known?: string[]; /** a preset base: its presets copy the file, so it carries no generated stamp */ unstamped?: boolean; /** computed paths of the family that clash with the app's own (a value where the app has a parent path, or the reverse) */ dropComputed?: string[]; /** fields of a list the family makes that the app has in another type, or that the family cannot make (url, image, id), by list then field */ fields?: Record<string, Record<string, string>>; /** actions the family makes that the app does not have; dropped (with their buttons) once nothing triggers them */ dropActions?: string[]; surfaces?: J[]; data?: J; /** buttons of carried actions, by surface; added at the end of the surface root */ buttons?: Record<string, J[]>; /** props of a composed component (List primary/actions, ...) that carry an action the family's UI leaves untriggered; by surface, then component id */ props?: Record<string, Record<string, J>>; /** key order of the app's `utopia` block, so a shell-made app writes the same file; an empty lists/computed/actions the app lacks is left out */ order?: string[]; /** keys of the file outside `utopia` that the family does not make (examples, tests), and the file's own key order */ root?: J; rootOrder?: string[]; /** other app-level keys (hosts, widget, triggers ...) the family does not make */ top?: J };
const missing = (a: J = {}, b: J = {}) => Object.fromEntries(Object.entries(a).filter(([k]) => !(k in b)));
/** The parts that hold something. */
const filled = (parts: Record<string, object>) => Object.fromEntries(Object.entries(parts).filter(([, v]) => Object.keys(v).length));
/** One form for two values that differ only in key order. */
const canon = (x: J): string => JSON.stringify(x, (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v));
/** The device work and calls an action does. */
function natives(x: J): Set<string> {
  const t = new Set<string>();
  JSON.stringify(x, (_, v) => ((typeof v?.native === "string" && t.add(v.native), typeof v?.call === "string" && t.add(`call:${v.call}`), v && typeof v === "object" && "ask" in v && t.add("ask")), v));
  return t;
}
/** Both have it and the app's differs: the app's wins (a family's default must not replace what the app did, e.g. a rate or a reset). */
const changed = (a: J = {}, b: J = {}, differs: (mine: J, theirs: J) => boolean) => Object.fromEntries(Object.entries(a).filter(([k, v]) => k in b && differs(v as J, b[k])));
const moreDeviceWork = (mine: J, theirs: J) => [...natives(mine)].some((n) => !natives(theirs).has(n)) || canon(mine) !== canon(theirs);
function behaviourExtras(a: J, b: J): Extras {
  const computed = { ...missing(a.computed, b.computed), ...changed(a.computed, b.computed, (v, w) => canon(v) !== canon(w)) };
  const actions = { ...missing(a.actions, b.actions), ...changed(a.actions, b.actions, moreDeviceWork) };
  return filled({ computed, actions });
}

/** A button's whole subtree (row, avatar, text...), the parts `mine` has left out. */
function subtrees(hit: J[], all: J[], mine: Set<string>): J[] {
  const add = [...hit], seen = new Set(hit.map((c) => c.id));
  for (let i = 0; i < add.length; i++) for (const id of [add[i].child, ...(Array.isArray(add[i].children) ? add[i].children : [])]) {
    const k = all.find((q) => q.id === id);
    if (k && !mine.has(id) && !seen.has(id)) { seen.add(id); add.push(k); }
  }
  return add;
}
/** Buttons of the actions only the app has, by surface. */
function eventButtons(orig: J, made: J, own: J): Record<string, J[]> {
  const buttons: Record<string, J[]> = {}, have = surfaceIds(made);
  for (const m of orig.messages ?? []) {
    const sid = m.createSurface?.surfaceId, cs: J[] = m.createSurface?.components ?? [];
    if (!have.includes(sid)) continue;
    const mine = new Set<string>(comps(made, sid).map((c: J) => c.id));
    const add = subtrees(cs.filter((c) => c.action?.event?.name in own && !mine.has(c.id)), cs, mine);
    if (add.length) buttons[sid] = add;
  }
  return buttons;
}

const kidsOf = (c: J) => [c.child, c.trigger, c.content, c.item?.view, c.children?.componentId, ...(Array.isArray(c.children) ? c.children : [])].filter(Boolean) as string[];
const fires = (v: unknown, names: string[]) => names.some((n) => JSON.stringify(v).includes(`"name":"${n}"`));
type Carry = { all: J[]; mine: Map<string, J>; sid: string; out: Extras; props: Record<string, Record<string, J>> };
function keep({ out, sid }: Carry, c: J): void {
  const have = ((out.buttons ??= {})[sid] ??= []);
  if (!have.some((q) => q.id === c.id)) have.push(c);
}
/** A whole piece of UI the family lacks (a list with its own row action): carry it from its highest missing parent. */
function carryPiece(x: Carry, c: J): void {
  const parent = (id: string) => x.all.find((q) => kidsOf(q).includes(id));
  let top = c;
  for (let up = parent(top.id); up && !x.mine.has(up.id) && up.id !== "root"; up = parent(top.id)) top = up;
  const sub = [top];
  for (let i = 0; i < sub.length; i++) for (const id of kidsOf(sub[i])) {
    const k = x.all.find((q) => q.id === id);
    if (k && !x.mine.has(id) && !sub.includes(k)) sub.push(k);
  }
  for (const k of sub) keep(x, k);
}
/** Carry c's differing props, then what they point at (a row view, a child). */
function carryProps(x: Carry, c: J, seen: Set<string>): void {
  if (seen.has(c.id)) return;
  seen.add(c.id);
  const theirs = x.mine.get(c.id);
  if (!theirs) keep(x, c);
  else for (const k of Object.keys(c)) if (JSON.stringify(c[k]) !== JSON.stringify(theirs[k])) ((x.props[x.sid] ??= {})[c.id] ??= {})[k] = c[k];
  for (const id of kidsOf(c)) { const k = x.all.find((q) => q.id === id); if (k) carryProps(x, k, seen); }
}
function carrySurface(x: Carry, loose: string[]): void {
  for (const c of x.all) {
    const theirs = x.mine.get(c.id);
    if (!theirs) { if (x.mine.size && fires(c, loose)) carryPiece(x, c); }
    else if (Object.keys(c).some((k) => JSON.stringify(c[k]) !== JSON.stringify(theirs[k]) && fires(c[k], loose))) carryProps(x, c, new Set());
  }
}
const triggers = (pkg: J) => { const t = new Set<string>(); JSON.stringify(pkg.messages, (_, v) => (v?.event?.name && t.add(v.event.name), v)); return t; };
/** Carrying one piece of UI can take the family's trigger of another action away: look again until every action the app's own screens trigger is reachable. */
function carryUnreachable(orig: J, made: J, out: Extras): void {
  const props: Record<string, Record<string, J>> = {}, origText = JSON.stringify(orig.messages ?? []);
  const looseIn = (pkg: J) => { const t = triggers(pkg); return Object.keys(orig.utopia.actions ?? {}).filter((n) => !t.has(n) && origText.includes(`"name":"${n}"`)); };
  let loose = looseIn(made);
  for (let pass = 0; pass < 4 && loose.length; pass++) {
    const base = pass ? withExtras(made, { ...out, props, buttons: out.buttons }) : made;
    for (const m of orig.messages ?? []) {
      const sid = m.createSurface?.surfaceId, mine = new Map<string, J>(comps(base, sid).map((c: J) => [c.id, c]));
      carrySurface({ all: m.createSurface?.components ?? [], mine, sid, out, props }, loose);
    }
    loose = looseIn(withExtras(made, { ...out, ...(Object.keys(props).length ? { props } : {}) }));
  }
  if (Object.keys(props).length) out.props = props;
}

/** Computed paths of the family that clash with the app's own. */
function clashes(a: J, b: J): string[] {
  const oc = Object.keys(a.computed ?? {});
  return Object.keys(b.computed ?? {}).filter((k) => !(k in (a.computed ?? {})) && oc.some((o) => o.startsWith(`${k}/`) || k.startsWith(`${o}/`)));
}
function fieldTypes(a: J, b: J): Record<string, Record<string, string>> {
  const fields: Record<string, Record<string, string>> = {};
  for (const [ln, fs] of Object.entries(a.lists ?? {}) as [string, Record<string, string>][]) if (b.lists?.[ln]) for (const [k, t] of Object.entries(fs)) if (b.lists[ln][k] !== t) (fields[ln] ??= {})[k] = t;
  return fields;
}
const more = (had: string[] = [], has: string[] = []) => had.some((h) => !has.includes(h));
const union = (a: string[] = [], b: string[] = []) => [...new Set([...a, ...b])];
const OWN_ELSEWHERE = ["id", "icon", "color", "category", "v", "permissions", "computed", "actions", "lists"];
/** Other app-level keys; the app's own triggers and options replace the family's. */
function topKeys(a: J, b: J): J {
  const top: J = missing(a, b);
  for (const k of OWN_ELSEWHERE) delete top[k];
  for (const k of ["schedule", "settings", "keys"]) if (k in a && JSON.stringify(a[k]) !== JSON.stringify(b[k])) top[k] = a[k];
  if (more(a.hosts, b.hosts)) top.hosts = union(b.hosts, a.hosts);
  if (more(a.shares, b.shares)) top.shares = union(b.shares, a.shares);
  return top;
}
/** The app's own seed rows (saved data points at their ids), and draft/ui/view defaults it has and the family lacks or sets otherwise. */
function dataExtras(da: J, db: J): J {
  const d: J = missing(da, db);
  for (const l of Object.keys(da)) if (Array.isArray(da[l]) && l in db && rowIds(da[l]) !== rowIds(db[l])) d[l] = da[l];
  // the app's value wins, the family's other keys stay
  for (const k of ["draft", "ui", "view"]) if (da[k] && typeof da[k] === "object" && Object.entries(da[k]).some(([f, v]) => canon(v as J) !== canon(db[k]?.[f]))) d[k] = { ...(db[k] ?? {}), ...da[k] };
  return d;
}

export function extras(orig: J, made: J): Extras {
  const a = orig.utopia, b = made.utopia, out: Extras = behaviourExtras(a, b);
  const buttons = eventButtons(orig, made, missing(a.actions, b.actions));
  if (Object.keys(buttons).length) out.buttons = buttons;
  carryUnreachable(orig, made, out);
  const have = surfaceIds(made);
  Object.assign(out, filled({
    lists: missing(a.lists, b.lists),
    dropComputed: clashes(a, b),
    fields: fieldTypes(a, b),
    top: topKeys(a, b),
    permissions: (a.permissions ?? []).filter((x: string) => !(b.permissions ?? []).includes(x)),
  }));
  const sa = a.contributes?.shortcuts ?? [], sb = b.contributes?.shortcuts ?? [];
  if (JSON.stringify(sa) !== JSON.stringify(sb)) out.shortcuts = sa;
  Object.assign(out, filled({
    dropActions: Object.keys(b.actions ?? {}).filter((k) => !(k in (a.actions ?? {}))),
    dropPermissions: (b.permissions ?? []).filter((x: string) => !(a.permissions ?? []).includes(x)),
    surfaces: (orig.messages ?? []).filter((m: J) => m.createSurface && !have.includes(m.createSurface.surfaceId)),
    data: dataExtras(startData(orig), startData(made)),
  }));
  return out;
}
/** `made` (spec-1, from compose) with the extras laid over it; does not change `made`. */
export function withExtras(made: J, x: Extras): J {
  const p = clone(made);
  Object.assign(p.utopia.computed ??= {}, x.computed); Object.assign(p.utopia.actions ??= {}, x.actions); Object.assign(p.utopia.lists ??= {}, x.lists);
  for (const [ln, fs] of Object.entries(x.fields ?? {})) Object.assign(p.utopia.lists[ln], fs);
  for (const k of x.dropComputed ?? []) delete p.utopia.computed[k];
  if (x.shortcuts) {
    const c = (p.utopia.contributes ??= {}); if (x.shortcuts.length) c.shortcuts = x.shortcuts; else delete c.shortcuts;
    if (!Object.keys(c).length) delete p.utopia.contributes;
  }
  if (x.permissions) p.utopia.permissions = [...new Set([...(p.utopia.permissions ?? []), ...x.permissions])];
  if (x.dropPermissions) {
    p.utopia.permissions = p.utopia.permissions.filter((q: string) => !x.dropPermissions!.includes(q));
    // the family's actions that need a dropped permission go, with the buttons and menu entries that trigger them
    const gone = new Set(Object.entries(p.utopia.actions ?? {}).filter(([, ops]) => JSON.stringify(ops).match(/"native":"([a-z]+)"/g)?.some((m) => x.dropPermissions!.includes(m.slice(10, -1)))).map(([k]) => k));
    for (const k of gone) delete p.utopia.actions[k];
    for (const [k, a] of Object.entries(p.utopia.keys ?? {})) if (gone.has((a as J)?.action)) delete p.utopia.keys[k];
    const evOf = (c: J) => c.action?.event?.name;
    for (const m of p.messages) {
      const cs: J[] = m.createSurface?.components; if (!cs) continue;
      const dead = new Set(cs.filter((c) => gone.has(evOf(c))).flatMap((c) => [c.id, c.child].filter(Boolean)));
      for (const c of cs) if (Array.isArray(c.actions)) c.actions = c.actions.filter((a: J) => !gone.has(evOf(a)));
      m.createSurface.components = cs.filter((c) => !dead.has(c.id)).map((c) => (Array.isArray(c.children) ? { ...c, children: c.children.filter((i: string) => !dead.has(i)) } : c));
    }
  }
  Object.assign(p.utopia, x.top);
  p.messages.push(...(x.surfaces ?? []));
  if (x.data) {
    // a list default that is an array only suits a ChoicePicker; a text input shown that array prints raw JSON (["Meat"]), so it gets the first value
    const picked = new Set<string>(); JSON.stringify(p.messages, (_, v) => { if (v?.component === "ChoicePicker" && typeof v.value?.["@path"] === "string") picked.add(v.value["@path"]); return v; });
    const draft = x.data.draft && typeof x.data.draft === "object" ? Object.fromEntries(Object.entries(x.data.draft as J).map(([k, v]) => [k, Array.isArray(v) && v.length === 1 && typeof v[0] === "string" && !picked.has(`/draft/${k}`) ? v[0] : v])) : undefined;
    Object.assign(p.messages[0].createSurface.dataModel, x.data, draft ? { draft } : {});
  }
  for (const [sid, byId] of Object.entries(x.props ?? {})) {
    const cs: J[] = p.messages.find((m: J) => m.createSurface?.surfaceId === sid).createSurface.components;
    for (const [id, o] of Object.entries(byId)) Object.assign(cs.find((c) => c.id === id), o);
  }
  for (const [sid, add] of Object.entries(x.buttons ?? {})) {
    const cs: J[] = p.messages.find((m: J) => m.createSurface?.surfaceId === sid).createSurface.components, root = cs.find((c) => c.id === "root");
    cs.push(...add);
    const inner = new Set(cs.flatMap((c) => [c.child, c.item?.view, c.children?.componentId, ...(Array.isArray(c.children) ? c.children : [])]));
    if (Array.isArray(root?.children)) root.children.push(...add.filter((c) => !inner.has(c.id) && (c.component !== "Text")).map((c) => c.id));
  }
  if (x.dropActions) { // the family's actions the app lacks go, unless the carried UI still triggers them
    const seen = new Set<string>(); let n = -1;
    while (n !== seen.size) { n = seen.size; JSON.stringify([p.messages, p.utopia.actions, p.utopia.schedule, p.utopia.settings, p.utopia.keys], (_, v) => (typeof v?.action === "string" && seen.add(v.action), typeof v?.event?.name === "string" && seen.add(v.event.name), typeof v?.call === "string" && seen.add(v.call), typeof v?.run === "string" && seen.add(v.run), v)); }
    for (const k of x.dropActions) if (!seen.has(k)) delete p.utopia.actions[k];
  }
  if (x.order) {
    const u = p.utopia as J;
    for (const k of ["lists", "computed", "actions", "permissions"]) if (!x.order.includes(k) && !Object.keys(u[k] ?? {}).length) delete u[k];
    p.utopia = Object.fromEntries([...x.order.filter((k) => k in u), ...Object.keys(u).filter((k) => !x.order!.includes(k))].map((k) => [k, u[k]]));
  }
  if (x.rootOrder) {
    Object.assign(p, x.root);
    return Object.fromEntries([...x.rootOrder.filter((k) => k in p), ...Object.keys(p).filter((k) => !x.rootOrder!.includes(k))].map((k) => [k, p[k]]));
  }
  return p;
}
