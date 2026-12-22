// App → spec: reads a spec-1 package (what a spec-2 file compiles to) and infers the Variant that compose() would need to make
// it again (ADR 0089). Pure. `same()` is the round-trip check: what must stay identical for saved data and permissions.
import type { Field, J, Variant } from "./family";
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

const sorted = (o: J) => JSON.stringify(Object.entries(o ?? {}).sort(([a], [b]) => (a < b ? -1 : 1)));
/** Why `made` is not the same app as `orig` (empty list = equivalent): same id, lists and field types (the new one may add), seed, permissions, action names, surfaces. */
export function diff(orig: J, made: J): string[] {
  const a = orig.utopia, b = made.utopia, out: string[] = [];
  if (a.id !== b.id) out.push("id");
  for (const [l, fs] of Object.entries(a.lists ?? {}) as [string, Record<string, string>][]) for (const [k, t] of Object.entries(fs)) if (b.lists?.[l]?.[k] !== t) out.push(`field:${l}.${k}`);
  if (JSON.stringify([...(a.permissions ?? [])].sort()) !== JSON.stringify([...(b.permissions ?? [])].sort())) out.push("permissions");
  for (const k of Object.keys(a.actions ?? {})) if (!(k in (b.actions ?? {}))) out.push(`action:${k}`);
  for (const h of a.shares ?? []) if (!(b.shares ?? []).includes(h)) out.push(`share:${h}`);
  // a computed path may not be both a value and a parent of other paths (the chart of one app, the chart value of the family)
  const cp = Object.keys(b.computed ?? {});
  for (const k of cp) if (cp.some((o) => o !== k && o.startsWith(`${k}/`)) ) out.push(`computed-collision:${k}`);
  for (const h of a.hosts ?? []) if (!(b.hosts ?? []).includes(h)) out.push(`host:${h}`);
  for (const k of Object.keys(a.computed ?? {})) if (!(k in (b.computed ?? {}))) out.push(`computed:${k}`);
  const sa = (orig.messages ?? []).map((m: J) => m.createSurface?.surfaceId), sb = (made.messages ?? []).map((m: J) => m.createSurface?.surfaceId);
  for (const s of sa) if (!sb.includes(s)) out.push(`surface:${s}`);
  const da = orig.messages?.[0]?.createSurface?.dataModel ?? {}, db = made.messages?.[0]?.createSurface?.dataModel ?? {};
  // saved data and links point at row ids: the seed keeps them
  for (const l of Object.keys(da)) if (Array.isArray(da[l]) && JSON.stringify(da[l].map((r: J) => r?.id)) !== JSON.stringify((db[l] ?? []).map((r: J) => r?.id)) && (db[l] || l in (a.lists ?? {}))) out.push(`seed-ids:${l}`);
  for (const k of Object.keys(da)) if (!["draft", "ui", "view"].includes(k) && !(k in db)) out.push(`data:${k}`);
  void sorted;
  return out;
}

/** What a hand-written app has that its family does not make: kept in the spec as data (ADR 0089), laid over the composed app. */
export type Extras = { /** the app's own quick actions (label + one of its actions, optional spoken phrase) replace the family's; [] when it has none */ shortcuts?: { label: string; action: string; phrase?: string }[]; computed?: J; actions?: J; lists?: J; permissions?: string[]; /** permissions the family asks for that the app never had */ dropPermissions?: string[]; /** problems the hand-written app already had (check/lint); the build lets exactly these through */ known?: string[]; /** a preset base: its presets copy the file, so it carries no generated stamp */ unstamped?: boolean; /** computed paths of the family that clash with the app's own (a value where the app has a parent path, or the reverse) */ dropComputed?: string[]; /** fields of a list the family makes that the app has in another type, or that the family cannot make (url, image, id), by list then field */ fields?: Record<string, Record<string, string>>; /** actions the family makes that the app does not have; dropped (with their buttons) once nothing triggers them */ dropActions?: string[]; surfaces?: J[]; data?: J; /** buttons of carried actions, by surface; added at the end of the surface root */ buttons?: Record<string, J[]>; /** props of a composed component (List primary/actions, ...) that carry an action the family's UI leaves untriggered; by surface, then component id */ props?: Record<string, Record<string, J>>; /** key order of the app's `utopia` block, so a shell-made app writes the same file; an empty lists/computed/actions the app lacks is left out */ order?: string[]; /** keys of the file outside `utopia` that the family does not make (examples, tests), and the file's own key order */ root?: J; rootOrder?: string[]; /** other app-level keys (hosts, widget, triggers ...) the family does not make */ top?: J };
const missing = (a: J = {}, b: J = {}) => Object.fromEntries(Object.entries(a).filter(([k]) => !(k in b)));
export function extras(orig: J, made: J): Extras {
  const a = orig.utopia, b = made.utopia, out: Extras = {};
  const natives = (x: J) => { const t = new Set<string>(); JSON.stringify(x, (_, v) => ((typeof v?.native === "string" && t.add(v.native), typeof v?.call === "string" && t.add(`call:${v.call}`), v && typeof v === "object" && "ask" in v && t.add("ask")), v)); return t; };
  // an action both have, where the app's does device work (notify, share...) the family's lacks: the app's wins
  // an action both have with a different body: the app's wins too (a family's default must not replace what the app did, e.g. a rate or a reset)
  const canon = (x: J): string => JSON.stringify(x, (_, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v));
  const redo = Object.fromEntries(Object.entries(a.actions ?? {}).filter(([k, ops]) => k in (b.actions ?? {}) && ([...natives(ops)].some((n) => !natives(b.actions[k]).has(n)) || canon(ops) !== canon(b.actions[k]))));
  const c = { ...missing(a.computed, b.computed), ...Object.fromEntries(Object.entries(a.computed ?? {}).filter(([k, v]) => k in (b.computed ?? {}) && canon(v) !== canon(b.computed[k]))) }, ac = missing(a.actions, b.actions), l = missing(a.lists, b.lists);
  if (Object.keys(c).length) out.computed = c;
  if (Object.keys(ac).length || Object.keys(redo).length) out.actions = { ...ac, ...redo };
  const buttons: Record<string, J[]> = {}, haveMsg = (made.messages ?? []).map((m: J) => m.createSurface?.surfaceId);
  for (const m of orig.messages ?? []) {
    const sid = m.createSurface?.surfaceId, cs: J[] = m.createSurface?.components ?? [];
    if (!haveMsg.includes(sid)) continue;
    const mine = new Set(comps(made, sid).map((c: J) => c.id));
    const hit = cs.filter((c) => c.action?.event?.name in ac && !mine.has(c.id));
    const add = [...hit], seen = new Set(hit.map((c) => c.id));
    for (let i = 0; i < add.length; i++) for (const id of [add[i].child, ...(Array.isArray(add[i].children) ? add[i].children : [])]) { const k = cs.find((q) => q.id === id); if (k && !mine.has(id) && !seen.has(id)) { seen.add(id); add.push(k); } } // a button's whole subtree (row, avatar, text...)
    if (add.length) buttons[sid] = add;
  }
  if (Object.keys(buttons).length) out.buttons = buttons;
  const props: Record<string, Record<string, J>> = {}, origText = JSON.stringify(orig.messages ?? []);
  const triggers = (pkg: J) => { const t = new Set<string>(); JSON.stringify(pkg.messages, (_, v) => (v?.event?.name && t.add(v.event.name), v)); return t; };
  const looseIn = (pkg: J) => { const t = triggers(pkg); return Object.keys(a.actions ?? {}).filter((n) => !t.has(n) && origText.includes(`"name":"${n}"`)); };
  let loose = looseIn(made);
  // carrying one piece of UI can take the family's trigger of another action away: look again until every action the app's own screens trigger is reachable
  for (let pass = 0; pass < 4 && loose.length; pass++) {
  const base = pass ? withExtras(made, { ...out, props, buttons: out.buttons }) : made;
  for (const m of orig.messages ?? []) {
    const sid = m.createSurface?.surfaceId, mine = new Map<string, J>(comps(base, sid).map((c: J) => [c.id, c]));
    const all: J[] = m.createSurface?.components ?? [], kids = (c: J) => [c.child, c.trigger, c.content, c.item?.view, c.children?.componentId, ...(Array.isArray(c.children) ? c.children : [])].filter(Boolean) as string[];
    for (const c of all) {
      const mc = mine.get(c.id);
      if (!mc && mine.size && loose.some((n) => JSON.stringify(c).includes(`"name":"${n}"`))) { // a whole piece of UI the family lacks (a list with its own row action): carry it from its highest missing parent
        let top = c; for (let up = all.find((q) => kids(q).includes(top.id)); up && !mine.has(up.id) && up.id !== "root"; up = all.find((q) => kids(q).includes(top.id))) top = up;
        const sub = [top]; for (let i = 0; i < sub.length; i++) for (const id of kids(sub[i])) { const k = all.find((q) => q.id === id); if (k && !mine.has(id) && !sub.includes(k)) sub.push(k); }
        const have = ((out.buttons ??= {})[sid] ??= []);
        for (const k of sub) if (!have.some((q) => q.id === k.id)) have.push(k);
        continue;
      }
      if (!mc) continue;
      const pick = (c: J, seenIds: Set<string>) => { // carry c's differing props, then what they point at (a row view, a child)
        if (seenIds.has(c.id)) return; seenIds.add(c.id);
        const m1 = mine.get(c.id);
        if (!m1) { const have = ((out.buttons ??= {})[sid] ??= []); if (!have.some((q) => q.id === c.id)) have.push(c); }
        else for (const k of Object.keys(c)) if (JSON.stringify(c[k]) !== JSON.stringify(m1[k])) ((props[sid] ??= {})[c.id] ??= {})[k] = c[k];
        for (const id of kids(c)) { const k = all.find((q) => q.id === id); if (k) pick(k, seenIds); }
      };
      const diffKeys = Object.keys(c).filter((k) => JSON.stringify(c[k]) !== JSON.stringify(mc[k]));
      if (diffKeys.some((k) => loose.some((n) => JSON.stringify(c[k]).includes(`"name":"${n}"`)))) pick(c, new Set());
    }
  }
  loose = looseIn(withExtras(made, { ...out, ...(Object.keys(props).length ? { props } : {}) }));
  }
  if (Object.keys(props).length) out.props = props;
  if (Object.keys(l).length) out.lists = l;
  const oc = Object.keys(a.computed ?? {}), mc = Object.keys(b.computed ?? {});
  const dc = mc.filter((k) => !(k in (a.computed ?? {})) && oc.some((o) => o.startsWith(`${k}/`) || k.startsWith(`${o}/`)));
  if (dc.length) out.dropComputed = dc;
  const fields: Record<string, Record<string, string>> = {};
  for (const [ln, fs] of Object.entries(a.lists ?? {}) as [string, Record<string, string>][]) if (b.lists?.[ln]) for (const [k, t] of Object.entries(fs)) if (b.lists[ln][k] !== t) (fields[ln] ??= {})[k] = t;
  if (Object.keys(fields).length) out.fields = fields;
  const top = missing(a, b); for (const k of ["id", "icon", "color", "category", "v", "permissions", "computed", "actions", "lists"]) delete top[k];
  for (const k of ["schedule", "settings", "keys"]) if (k in a && JSON.stringify(a[k]) !== JSON.stringify(b[k])) top[k] = a[k]; // the app's own triggers and options replace the family's
  if (a.hosts?.some((h: string) => !(b.hosts ?? []).includes(h))) top.hosts = [...new Set([...(b.hosts ?? []), ...a.hosts])];
  if ((a.shares ?? []).some((h: string) => !(b.shares ?? []).includes(h))) top.shares = [...new Set([...(b.shares ?? []), ...a.shares])];
  if (Object.keys(top).length) out.top = top;
  const perms = (a.permissions ?? []).filter((x: string) => !(b.permissions ?? []).includes(x));
  if (perms.length) out.permissions = perms;
  const sa = a.contributes?.shortcuts ?? [], sb = b.contributes?.shortcuts ?? []; if (JSON.stringify(sa) !== JSON.stringify(sb)) out.shortcuts = sa;
  const da0 = Object.keys(b.actions ?? {}).filter((k) => !(k in (a.actions ?? {}))); if (da0.length) out.dropActions = da0;
  const drop = (b.permissions ?? []).filter((x: string) => !(a.permissions ?? []).includes(x));
  if (drop.length) out.dropPermissions = drop;
  const have = (made.messages ?? []).map((m: J) => m.createSurface?.surfaceId);
  const surfaces = (orig.messages ?? []).filter((m: J) => m.createSurface && !have.includes(m.createSurface.surfaceId));
  if (surfaces.length) out.surfaces = surfaces;
  const da = orig.messages?.[0]?.createSurface?.dataModel ?? {}, db = made.messages?.[0]?.createSurface?.dataModel ?? {};
  const d = missing(da, db);
  for (const l of Object.keys(da)) if (Array.isArray(da[l]) && l in db && JSON.stringify(da[l].map((r: J) => r?.id)) !== JSON.stringify((db[l] ?? []).map((r: J) => r?.id))) d[l] = da[l]; // the app's own seed rows (saved data points at their ids)
  // draft/ui/view defaults the app has and the family lacks or sets otherwise: the app's value wins, the family's other keys stay
  for (const k of ["draft", "ui", "view"]) if (da[k] && typeof da[k] === "object" && Object.entries(da[k]).some(([f, v]) => canon(v) !== canon(db[k]?.[f]))) d[k] = { ...(db[k] ?? {}), ...da[k] };
  if (Object.keys(d).length) out.data = d;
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
