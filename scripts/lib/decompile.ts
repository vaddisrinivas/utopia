// What an app has that its family does not make (extras, kept in its spec), laid over the family app at every build (ADR 0089), and diff(): what must stay
// identical for saved data and permissions. Pure.
import type { J } from "@utopia/ai/family";
import { clone } from "@utopia/util/json";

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

/** What an app has that its family does not make: kept in the spec as data (ADR 0089), laid over the composed app. */
export type Extras = { /** the app's own quick actions (label + one of its actions, optional spoken phrase) replace the family's; [] when it has none */ shortcuts?: { label: string; action: string; phrase?: string }[]; computed?: J; actions?: J; lists?: J; permissions?: string[]; /** permissions the family asks for that the app never had */ dropPermissions?: string[]; /** problems the hand-written app already had (check/lint); the build lets exactly these through */ known?: string[]; /** a preset base: its presets copy the file, so it carries no generated stamp */ unstamped?: boolean; /** computed paths of the family that clash with the app's own (a value where the app has a parent path, or the reverse) */ dropComputed?: string[]; /** fields of a list the family makes that the app has in another type, or that the family cannot make (url, image, id), by list then field */ fields?: Record<string, Record<string, string>>; /** actions the family makes that the app does not have; dropped (with their buttons) once nothing triggers them */ dropActions?: string[]; surfaces?: J[]; data?: J; /** buttons of carried actions, by surface; added at the end of the surface root */ buttons?: Record<string, J[]>; /** props of a composed component (List primary/actions, ...) that carry an action the family's UI leaves untriggered; by surface, then component id */ props?: Record<string, Record<string, J>>; /** key order of the app's `utopia` block, so a shell-made app writes the same file; an empty lists/computed/actions the app lacks is left out */ order?: string[]; /** keys of the file outside `utopia` that the family does not make (examples, tests), and the file's own key order */ root?: J; rootOrder?: string[]; /** other app-level keys (hosts, widget, triggers ...) the family does not make */ top?: J };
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
