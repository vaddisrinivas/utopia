// The widgets placed on the OS screens, as nodes (nodes.ts): a widget as the plain nodes the OS widgets and the watch draw (ADR 0060): text, stat, ring, list (check rows), chart. Read from the widget's own JSON and the data it is
// allowed to read (grants), written to the App Group / Glance snapshot; no app code ever runs in the widget process.
import type { JsonObject } from "../../src/a2ui";
import { nodesOf, type Node } from "./nodes";
import { link } from "../../src/brand";
import { page } from "./page";
import { library } from "./device";
import { custom, dataFor, findWidget, type WidgetDef } from "./widgets";

export type PlacedWidget = { key: string; title: string; url: string; sizes: string[]; nodes: Node[] };
export type WidgetsSnapshot = { v: 1; at: number; widgets: PlacedWidget[] };

/** A widget by reference ("yours" for a custom one). */
const defOf = (app: string, id: string): { def: WidgetDef; own?: ReturnType<typeof library.get> } | null => {
  if (app === "yours") { const d = custom.list().find((w) => w.id === id); return d ? { def: d } : null; }
  const p = library.get(app), d = p && findWidget(p, id);
  return p && d ? { def: d, own: p } : null;
};
/** The widgets placed on the OS home / lock screens: the person's choice in Home (the page's widget blocks, in order), at most `max`. A multi-source widget carries only the data its grants allow. */
export function widgetsSnapshot(max = 8): WidgetsSnapshot {
  const widgets = page.get().flatMap((b) => {
    if (b.type !== "widget") return [];
    const x = defOf(b.app, b.widget);
    return x ? [{ key: b.id, title: x.def.title, url: x.own ? link(`app/${encodeURIComponent(b.app)}`) : link(), sizes: x.def.sizes, nodes: nodesOf(x.def, dataFor(x.def, x.own ?? undefined, x.def.id)) }] : [];
  }).slice(0, max);
  return { v: 1, at: Date.now(), widgets };
}

export { nodesOf, type Node };
