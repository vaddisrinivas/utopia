// Small builders for the Fitness and Food showcase apps (L33a): components, surfaces, Notion-typed list schemas. Pure; no I/O except load/save.
import { readFileSync, writeFileSync } from "node:fs";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type J = any;
export const CAT = "https://utopia.dev/catalog/v1";
export const P = (path: string) => ({ "@path": path });
export const F = (fn: string, args: J = {}) => ({ "@call": fn, args });
export const fs = (value: string) => F("formatString", { value });
export const load = (id: string): J => JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8"));
/** One space of indent; any value whose JSON fits in `width` characters stays on one line (a component, an op, a seed row), so a big app is about as long as its data, not twice that (FS lane). */
export function fmt(v: J, width = 200, pad = ""): string {
  const flat = JSON.stringify(v);
  if (flat === undefined || flat.length <= width || v === null || typeof v !== "object") return flat;
  const next = `${pad} `;
  if (Array.isArray(v)) return `[\n${v.map((x) => next + fmt(x, width, next)).join(",\n")}\n${pad}]`;
  return `{\n${Object.entries(v).map(([k, x]) => `${next}${JSON.stringify(k)}: ${fmt(x, width, next)}`).join(",\n")}\n${pad}}`;
}
/** The rest of apps/: one space of indent, a final newline; a big app (over 100 KB) in the line-per-node layout of `fmt`. */
export const save = (id: string, app: J) => writeFileSync(`apps/${id}.utopia.json`, (JSON.stringify(app).length > 1e5 ? fmt(app) : JSON.stringify(app, null, 1)) + "\n");

type Opt = Record<string, unknown>;
export const text = (id: string, t: unknown, o: Opt = {}): J[] => [{ id, component: "Text", text: t, ...o }];
export const icon = (id: string, name: string): J[] => [{ id, component: "Icon", name }];
/** A button with a text label; `ctx` is the event context. Returns two components: the label and the button. */
export const btn = (id: string, label: string, event: string, o: Opt = {}, ctx?: J): J[] => [
  { id: `${id}_t`, component: "Text", text: label },
  { id, component: "Button", child: `${id}_t`, action: { event: { name: event, ...(ctx ? { context: ctx } : {}) } }, ...o },
];
export const iconBtn = (id: string, name: string, event: string, label: string, o: Opt = {}): J[] => [
  ...icon(`${id}_i`, name),
  { id, component: "Button", child: `${id}_i`, action: { event: { name: event } }, variant: "borderless", "@accessibility": { label }, ...o },
];
export const row = (id: string, children: string[], o: Opt = {}): J[] => [{ id, component: "Row", children, align: "center", ...o }];
export const col = (id: string, children: string[], o: Opt = {}): J[] => [{ id, component: "Column", children, ...o }];
export const card = (id: string, child: string, o: Opt = {}): J[] => [{ id, component: "Card", child, ...o }];
export const stat = (id: string, label: string, value: unknown, caption?: string): J[] => [{ id, component: "Stat", label, value, ...(caption ? { caption } : {}) }];
export const field = (id: string, label: string, path: string, variant = "shortText", o: Opt = {}): J[] => [{ id, component: "TextField", label, variant, value: P(path), ...o }];
export const list = (id: string, path: string, view: string, o: Opt = {}): J[] => [{ id, component: "List", children: { path }, item: { view }, ...o }];
export const flat = (...parts: (J[] | J)[]): J[] => parts.flatMap((p) => (Array.isArray(p) ? p : [p]));

/** A screen: the components in order, a `root` Column over `kids`. */
export function surface(surfaceId: string, kids: string[], ...parts: (J[] | J)[]): J {
  return { version: "1.0", createSurface: { surfaceId, catalogId: CAT, components: [...col("root", kids), ...flat(...parts)] } };
}
/** A screen with a back button and a title above `kids`. */
export function screen(surfaceId: string, title: string, kids: string[], ...parts: (J[] | J)[]): J {
  return surface(surfaceId, ["head", ...kids], row("head", ["b_back", "title"]), iconBtn("b_back", "arrow-left", "back", "Back"), text("title", `# ${title}`, { weight: 1 }), ...parts);
}

/** A field's Notion property type, by the one rule the apps use (and test/showcase-fitfood.test.ts checks): the first text is the title; a date format is a date; x-utopia-choice a select;
 *  x-utopia-multiline rich_text; a boolean a checkbox; a number a number. The JSON schema keeps no Notion keyword (the checker refuses unknown ones). */
export type NT = "title" | "rich_text" | "number" | "select" | "date" | "checkbox" | "url";
const shape = (nt: NT, type: string, fmt?: string): J =>
  nt === "select" ? { type, "x-utopia-choice": true } : nt === "rich_text" ? { type, "x-utopia-multiline": true } : nt === "date" ? { type, format: fmt ?? "date" } : { type };
export function notionList(props: Record<string, [("string" | "number" | "boolean"), NT]>): J {
  return { type: "array", items: { type: "object", properties: Object.fromEntries(Object.entries(props).map(([k, [type, nt]]) => [k, shape(nt, type)])) } };
}
/** Make an existing list's fields say their Notion type the one way above (select and rich_text flags; the rest is already in the type). */
export function annotate(schema: J, list: string, types: Record<string, NT>) {
  const p = schema.properties[list]?.items?.properties;
  if (!p) throw new Error(`no list ${list}`);
  for (const [k, nt] of Object.entries(types)) {
    if (!p[k]) throw new Error(`no field ${list}.${k}`);
    if (nt === "select") p[k]["x-utopia-choice"] = true;
    else if (nt === "rich_text") p[k]["x-utopia-multiline"] = true;
  }
}
/** A surface appended once: replaced when one with this id is already there (so a rerun is the same file). */
export function putSurface(app: J, msg: J) {
  const id = msg.createSurface.surfaceId, i = app.messages.findIndex((m: J) => m.createSurface.surfaceId === id);
  if (i >= 0) app.messages[i] = msg;
  else app.messages.push(msg);
}
export const putComponents = (app: J, surfaceId: string, comps: J[]) => {
  const s = app.messages.find((m: J) => m.createSurface.surfaceId === surfaceId).createSurface;
  for (const c of comps) {
    const i = s.components.findIndex((x: J) => x.id === c.id);
    if (i >= 0) s.components[i] = c;
    else s.components.push(c);
  }
  return s;
};
export const uniq = <T,>(xs: T[]) => [...new Set(xs)];
export const seedOf = (app: J) => app.messages[0].createSurface.dataModel as Record<string, J>;
export const dataSchema = (app: J) => app.utopia.data.schema;

/** A copy of lists (schema + seed rows) from the workspace app: the same data in every family member. */
export function listsOf(app: J, names: string[], rows = 12): { props: J; seed: J } {
  const props: J = {}, seed: J = {};
  for (const n of names) {
    props[n] = structuredClone(dataSchema(app).properties[n]);
    seed[n] = structuredClone(seedOf(app)[n] ?? []).slice(0, rows);
  }
  return { props, seed };
}
/** A family member: its own small screens over the same lists. */
export function member(base: J, o: {
  id: string; name: string; description: string; icon: string; color?: string; category: string; lists: string[]; extraLists?: Record<string, J>; extraSeed?: J; rows?: number;
  grants: string[]; shares?: string[]; uses?: string[]; hosts?: string[]; surfaces: J[]; actions: Record<string, J[]>; computed?: Record<string, J>; widget?: J[]; settings?: J; ui?: Record<string, J>;
}): J {
  const { props, seed } = listsOf(base, o.lists, o.rows);
  const dm = { ...seed, ...(o.extraSeed ?? {}), ...(o.settings ? { settings: o.settings } : {}), ...(o.ui ?? {}) };
  const first = structuredClone(o.surfaces[0]);
  first.createSurface.dataModel = dm;
  return {
    $schema: base.$schema, spec: "2", name: o.name, description: o.description, messages: [first, ...o.surfaces.slice(1)],
    utopia: {
      id: o.id, icon: o.icon, color: o.color ?? base.utopia.color, category: o.category,
      permissions: { grants: o.grants, ...(o.hosts ? { hosts: o.hosts } : {}) },
      data: { ...(o.shares ? { shares: o.shares } : {}), ...(o.uses ? { uses: o.uses } : {}), ...(o.computed ? { computed: o.computed } : {}), schema: { type: "object", properties: { ...props, ...(o.extraLists ?? {}) } } },
      actions: o.actions,
      ...(o.widget ? { widget: o.widget } : {}),
    },
  };
}
