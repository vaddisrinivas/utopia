// Component packs: new building blocks kept as DATA (docs/design/component-packs.md), the same declarative way connectors are.
// A block is a TEMPLATE of existing catalog components with {"$prop"} and {"$slot"} holes — never code. An app lists the packs
// it uses in utopia.blocks (a built-in pack's id, or its own pack inline); before a screen is shown each block instance is
// expanded into the plain components it stands for, so the renderer and check() only ever see built-in components. Pure: no React,
// so package.ts (and scripts/publish.mts through it) and the renderer share one resolver.

import { w as say } from "../utopia/say";

/** One block: a template, `root` the id of its top component, `components` the template (existing catalog components only). */
export type Block = { root: string; components: Record<string, unknown>[]; props?: string[]; slots?: string[] };
/** A pack of blocks, named by the component name an app writes (e.g. "Section"). Grants nothing: blocks are pure layout. */
export type ComponentPack = { id: string; name: string; icon?: string; description?: string; blocks: Record<string, Block> };

const ID = /^[a-z0-9][a-z0-9-]*$/, BLOCK = /^[A-Za-z][A-Za-z0-9]*$/, IDENT = /^[A-Za-z_]\w*$/;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const said = (v: unknown) => typeof v === "string" && v.trim() !== "";

// The built-in packs every Utopia ships. Shared, so any app may name one by id without carrying its own copy.
export const BUILTIN_PACKS: Record<string, ComponentPack> = {
  layout: {
    id: "layout", name: "Layout blocks", icon: "🧱", description: "Small compositions of built-in components.",
    blocks: {
      // A label on the left and a value on the right, on one line.
      Field: { root: "r", props: ["label", "value"], components: [
        { id: "r", component: "Row", children: ["l", "v"], justify: "spaceBetween", align: "center" },
        { id: "l", component: "Text", text: { $prop: "label" }, variant: "caption" },
        { id: "v", component: "Text", text: { $prop: "value" } },
      ] },
      // A titled card wrapping one slot of content.
      Section: { root: "c", props: ["title"], slots: ["body"], components: [
        { id: "c", component: "Card", child: "col" },
        { id: "col", component: "Column", children: ["h", "b"] },
        { id: "h", component: "Text", text: { $prop: "title" } },
        { id: "b", component: "Column", children: [{ $slot: "body" }] },
      ] },
    },
  },
  sharing: {
    id: "sharing", name: "Sharing blocks", icon: "👥", description: "Who an app is shared with, live (shared.ts), and a way to invite more.",
    blocks: {
      // Faces of the people it's shared with, "Shared · N people" (or "Only you"), and Invite: the app's `invite` action, usually [{"native": "invite"}].
      ShareBar: { root: "r", components: [
        { id: "r", component: "Row", children: ["who", "t", "b"], align: "center" },
        { id: "who", component: "List", direction: "horizontal", children: { componentId: "av", path: "/$apps/$share/members" } },
        { id: "av", component: "Avatar", name: { "@path": "name" }, size: 28, "@accessibility": { label: { "@path": "name" } } },
        { id: "t", component: "Text", variant: "caption", weight: 1, text: { "@call": "if", args: { condition: { "@path": "/$apps/$share/on" }, then: { "@call": "formatString", args: { value: "Shared live · ${/$apps/$share/count} people" } }, else: "Only you · invite people to share it live" } } },
        { id: "b", component: "Button", variant: "borderless", child: "bt", action: { event: { name: "invite" } }, "@accessibility": { label: "Invite people or see who's in" } },
        { id: "bt", component: "Text", text: "👥 Invite" },
      ] },
    },
  },
};

/** Why a component pack can't be used, or []. `known` are the catalog's built-in component names (a block may not shadow or nest them). */
export function blockProblems(pack: unknown, known: ReadonlySet<string>, where = "blocks"): string[] {
  if (!isObj(pack)) return [`${where} must be an object`];
  const out: string[] = [], w = `${where} ${String(pack.id ?? "")}`.trim();
  if (typeof pack.id !== "string" || !ID.test(pack.id)) out.push(`${where}: id must be lowercase letters, digits and -`);
  if (!said(pack.name)) out.push(`${w}: needs a name`);
  if (!isObj(pack.blocks) || !Object.keys(pack.blocks).length) return (out.push(`${w}: needs blocks`), out);
  for (const [name, b] of Object.entries(pack.blocks)) {
    const at = `${w}.${name}`;
    if (!BLOCK.test(name)) out.push(`${at}: a block name must start with a letter and be letters and digits`);
    if (known.has(name)) out.push(`${at}: "${name}" is a built-in component; pick another name`);
    if (!isObj(b)) { out.push(`${at}: must be an object`); continue; }
    if (!Array.isArray(b.components) || !b.components.length) { out.push(`${at}: needs components`); continue; }
    const ids = new Set<string>();
    for (const d of b.components) {
      if (!isObj(d)) { out.push(`${at}: each component must be an object`); continue; }
      if (typeof d.id !== "string" || !IDENT.test(d.id)) out.push(`${at}: a component id must be a word, not ${JSON.stringify(d.id)}`);
      else if (ids.has(d.id)) out.push(`${at}: two components share the id "${d.id}"`);
      else ids.add(d.id as string);
      if (typeof d.component !== "string" || !known.has(d.component)) out.push(`${at}: component ${JSON.stringify(d.component)} isn't a built-in component (blocks can't nest blocks)`);
    }
    if (typeof b.root !== "string" || !ids.has(b.root)) out.push(`${at}: root must name one of its components`);
    for (const k of ["props", "slots"] as const) if (b[k] !== undefined && !(Array.isArray(b[k]) && (b[k] as unknown[]).every((s) => typeof s === "string"))) out.push(`${at}: ${k} must be a list of names`);
  }
  return out;
}

/** The problems in an app's utopia.blocks: each entry is a built-in pack's id, or its own pack inline. */
export function blocksProblems(list: unknown, known: ReadonlySet<string>): string[] {
  if (list === undefined) return [];
  if (!Array.isArray(list)) return ["blocks must be a list"];
  return list.flatMap((x, i) => (typeof x === "string" ? (Object.hasOwn(BUILTIN_PACKS, x) ? [] : [`blocks: "${x}" isn't a built-in pack`]) : blockProblems(x, known, `blocks[${i}]`)));
}

/** The blocks an app's utopia.blocks resolves to (built-in packs by id, its own inline), block name → template. A bad inline pack is left out. */
const SAY = new Set(["text", "label", "title", "placeholder", "caption", "hint", "then", "else", "value"]);
/** A built-in block's words in the person's language (inline packs are the app's own, and `localize` does those). */
const spoken = (v: unknown, k = ""): unknown => {
  if (typeof v === "string") return SAY.has(k) && /\p{L}{2}/u.test(v) ? say(v) : v;
  const keep = <T,>(a: T, b: T, same: boolean) => (same ? a : b); // untouched (English): the very same object
  if (Array.isArray(v)) { const m = v.map((x) => spoken(x, k)); return keep(v, m, m.every((x, n) => x === v[n])); }
  if (isObj(v)) { const e = Object.entries(v).map(([a, b]) => [a, spoken(b, a)] as const); return keep(v, Object.fromEntries(e), e.every(([a, b]) => b === (v as Record<string, unknown>)[a])); }
  return v;
};
export function blockMap(list: unknown): Record<string, Block> {
  const out: Record<string, Block> = {};
  for (const x of Array.isArray(list) ? list : []) {
    const pack = typeof x === "string" ? (BUILTIN_PACKS[x] && (spoken(BUILTIN_PACKS[x]) as ComponentPack)) : isObj(x) && isObj(x.blocks) ? (x as unknown as ComponentPack) : undefined;
    if (pack) for (const [name, b] of Object.entries(pack.blocks)) if (isObj(b) && Array.isArray(b.components)) out[name] = b as Block;
  }
  return out;
}

const DROP = Symbol("drop");
/** Fills {"$prop"}/{"$slot"} holes from one block instance; a hole with nothing behind it drops its key (like a connector's {arg}). */
const fill = (v: unknown, props: Record<string, unknown>, slots: Record<string, unknown>): unknown => {
  if (Array.isArray(v)) return v.map((x) => fill(x, props, slots)).filter((x) => x !== DROP);
  if (isObj(v)) {
    const keys = Object.keys(v);
    if (keys.length === 1 && (keys[0] === "$prop" || keys[0] === "$slot") && typeof v[keys[0]] === "string") {
      const bag = keys[0] === "$prop" ? props : slots, name = v[keys[0]] as string;
      return Object.hasOwn(bag, name) && bag[name] !== undefined ? bag[name] : DROP;
    }
    const o: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v)) { const s = fill(val, props, slots); if (s !== DROP) o[k] = s; }
    return o;
  }
  return v;
};

/** Expands one block instance into the plain components it stands for: template ids are made unique (the root takes the instance's id). */
function instantiate(instance: Record<string, unknown>, block: Block): Record<string, unknown>[] {
  const self = instance.id;
  if (typeof self !== "string") return [instance]; // a bad id: left for the processor to reject
  const { id: _id, component: _c, slots: slotMap, weight, "@accessibility": a11y, ...props } = instance;
  const slots = isObj(slotMap) ? slotMap : {};
  const idMap = new Map(block.components.map((d) => [String(d.id), String(d.id) === block.root ? self : `${self}__${String(d.id)}`]));
  const remap = (r: unknown) => (typeof r === "string" && idMap.has(r) ? idMap.get(r)! : r);
  return block.components.map((raw) => {
    const d = fill(raw, props, slots) as Record<string, unknown>;
    d.id = idMap.get(String(raw.id))!;
    for (const k of ["child", "trigger", "content"]) if (typeof d[k] === "string") d[k] = remap(d[k]);
    if (Array.isArray(d.children)) d.children = d.children.map(remap);
    else if (isObj(d.children) && typeof d.children.componentId === "string") d.children = { ...d.children, componentId: remap(d.children.componentId) };
    if (Array.isArray(d.tabs)) d.tabs = d.tabs.map((t) => (isObj(t) && typeof t.child === "string" ? { ...t, child: remap(t.child) } : t));
    if (d.id === self) { // the instance's own layout and accessibility ride on the block's root
      if (weight !== undefined && d.weight === undefined) d.weight = weight;
      if (a11y !== undefined && d["@accessibility"] === undefined) d["@accessibility"] = a11y;
    }
    return d;
  });
}

/** A components array with every block instance expanded in place; a component that is not a block is left untouched. */
export const expandComponents = (components: unknown, blocks: Record<string, Block>): unknown =>
  !Array.isArray(components) ? components : components.flatMap((d) => (isObj(d) && typeof d.component === "string" && blocks[d.component] ? instantiate(d, blocks[d.component]) : [d]));

/** The A2UI messages of an app with every block instance expanded (createSurface and updateComponents). No blocks: returned as given. */
export function expandMessages(messages: unknown, blocks: Record<string, Block>): unknown {
  if (!Array.isArray(messages) || !Object.keys(blocks).length) return messages;
  return messages.map((m) => {
    if (!isObj(m)) return m;
    const body = m.createSurface ?? m.updateComponents;
    if (!isObj(body) || !Array.isArray(body.components)) return m;
    const next = { ...body, components: expandComponents(body.components, blocks) };
    return m.createSurface ? { ...m, createSurface: next } : { ...m, updateComponents: next };
  });
}
