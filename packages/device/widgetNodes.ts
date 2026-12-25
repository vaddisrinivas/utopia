// The widgets placed on the OS screens, as nodes (nodes.ts): a widget as the plain nodes the OS widgets and the watch draw (ADR 0060): text, stat, ring, list (check rows), chart. Read from the widget's own JSON and the data it is
// allowed to read (grants), written to the App Group / Glance snapshot; no app code ever runs in the widget process.
import type { JsonObject } from "@utopia/a2ui";
import { nodesOf, type Node } from "./nodes";
import { workOf } from "@utopia/net/manage";
import { link } from "@utopia/util/brand";
import { w } from "@utopia/util/say";
import { page } from "./page";
import { library } from "./device";
import { onlySamples } from "./home";
import { aiUse } from "./aiBudget";
import { custom, dataFor, findWidget, type WidgetDef } from "./widgets";

/** `buttons` carry the Quick actions key (widget.ts saves each button there), so a tap is drained by the one tap path; `look` is the widget's tokens (tint: wallpaper or none); `aiLeft` only when the widget opted in to AI. */
export type PlacedWidget = { key: string; title: string; url: string; sizes: string[]; nodes: Node[]; buttons: { label: string; k: string; confirm?: boolean }[]; look?: WidgetDef["look"]; aiLeft?: number };
export type WidgetsSnapshot = { v: 1; at: number; widgets: PlacedWidget[] };

/** A widget by reference ("yours" for a custom one). */
const defOf = (app: string, id: string): { def: WidgetDef; own?: ReturnType<typeof library.get> } | null => {
  if (app === "yours") { const d = custom.list().find((w) => w.id === id); return d ? { def: d } : null; }
  const p = library.get(app), d = p && findWidget(p, id);
  return p && d ? { def: d, own: p } : null;
};
/** The widgets placed on the OS home / lock screens: the person's choice in Home (the page's widget blocks, in order), at most `max`. A multi-source widget carries only the data its grants allow; one that shows a managed workspace's app carries none. */
export function widgetsSnapshot(max = 8, keyOf: (label: string) => string | undefined = () => undefined): WidgetsSnapshot {
  const widgets = page.get().flatMap((b) => {
    if (b.type !== "widget") return [];
    const x = defOf(b.app, b.widget);
    return x ? [{ key: b.id, title: x.def.title, url: x.own ? link(`app/${encodeURIComponent(b.app)}`) : link(), sizes: x.def.sizes, nodes: [b.app, ...(x.def.sources ?? []).map((s) => s.app)].some((a) => workOf(a)) ? [{ t: "text" as const, text: w("Open it to see") }] : x.own && onlySamples(x.own) ? [] : nodesOf(x.def, dataFor(x.def, x.own ?? undefined, x.def.id)), buttons: (x.def.buttons ?? []).flatMap((b) => { const k = keyOf(b.label); return k ? [{ label: b.label, k, ...(b.confirm && { confirm: true }) }] : []; }), ...(x.def.look && { look: x.def.look }), ...(x.def.ai && { aiLeft: aiUse.left(x.def.id, x.def.ai.perDay) }) }] : [];
  }).slice(0, max);
  return { v: 1, at: Date.now(), widgets };
}

export { nodesOf, type Node };
