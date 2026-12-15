// A widget as the plain nodes the OS widgets and the watch draw (ADR 0060): text, stat, ring, list (check rows), chart. Pure: the widget's JSON and the data it may read in, nodes out.
import { getAt, parsePointer, type JsonObject } from "../../src/a2ui";
import type { WidgetDef } from "../../packages/spec/src/format";

export type Node =
  | { t: "text"; text: string }
  | { t: "stat"; label: string; value: string }
  | { t: "ring"; pct: number; label: string }
  | { t: "list"; items: string[] }
  | { t: "chart"; label: string; points: number[] };
type Comp = WidgetDef["components"][number];
const val = (d: JsonObject, v: unknown): unknown => (v && typeof v === "object" && "@path" in v ? getAt(d, parsePointer(String((v as { "@path": string })["@path"])) ?? []) : v);
const str = (v: unknown) => (typeof v === "number" ? String(+v.toFixed(v < 10 ? 1 : 0)) : v === undefined || v === null ? "–" : String(v));
const rowText = (r: unknown, field?: string) => (r && typeof r === "object" ? str((r as Record<string, unknown>)[field ?? "title"] ?? Object.values(r).find((x) => typeof x === "string")) : str(r));

/** Walks the widget's tree in order and turns each part it knows into a node. Parts it doesn't know are skipped (a watch draws less than a phone). */
export function nodesOf(def: WidgetDef, data: JsonObject): Node[] {
  const by = new Map(def.components.map((c) => [c.id, c])), out: Node[] = [];
  const walk = (c: Comp | undefined, depth = 0) => {
    if (!c || depth > 6) return;
    if (c.component === "Text") out.push({ t: "text", text: str(val(data, c.text)) });
    else if (c.component === "Stat") out.push({ t: "stat", label: str(val(data, c.label)), value: str(val(data, c.value)) });
    else if (c.component === "Ring" || c.component === "Progress") { const v = Number(val(data, c.value)), max = Number(val(data, c.max) ?? 1) || 1; out.push({ t: "ring", pct: Math.max(0, Math.min(1, v / max)) || 0, label: str(val(data, c.label)) }); }
    else if (c.component === "List" && c.children && typeof c.children === "object" && !Array.isArray(c.children)) {
      const ch = c.children as { componentId: string; path: string }, rows = val(data, { "@path": ch.path }), tpl = by.get(ch.componentId), f = tpl && tpl.text && typeof tpl.text === "object" ? String((tpl.text as { "@path"?: string })["@path"] ?? "") : "";
      out.push({ t: "list", items: (Array.isArray(rows) ? rows : []).slice(0, 5).map((r) => rowText(r, f || undefined)) });
    } else if (c.component === "Plot" || c.component === "Chart") {
      const rows = val(data, c.data), vk = String(c.valueKey ?? "value");
      out.push({ t: "chart", label: str(val(data, c.label)), points: (Array.isArray(rows) ? rows : []).map((r) => Number((r as Record<string, unknown>)?.[vk])).filter(Number.isFinite).slice(-8) });
    }
    if (Array.isArray(c.children)) for (const id of c.children) walk(by.get(String(id)), depth + 1);
  };
  walk(by.get("root"));
  return out;
}
