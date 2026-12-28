// Which pictures, charts, maps and boards each app shows, and what data is behind them (PROOF-N1).
//   tsx scripts/visuals.mts --write    raise test/visuals.floor.json
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";

/** As much of an app file as this script reads. */
type Comp = { id?: string; component?: string; item?: unknown; [prop: string]: unknown };
type Surface = { surfaceId: string; components?: Comp[] };
type App = { messages?: { createSurface?: Surface; updateComponents?: Surface }[]; utopia?: { computed?: Computed; data?: { computed?: Computed } } };
type Computed = Record<string, unknown>;
type Obj = Record<string, unknown>;
/** Components a person looks at (and Slider, whose loss is judged apart). */
export const VISUAL = new Set("ARScene Avatar Board Calendar Carousel Chart Countdown Embed Game Gauge Gradient Heatmap Image Map Media Plot Plot3D Progress QR Ring Rive Scene3D Sketch Skia Svg TimeGrid Tree VegaChart Video Waveform Lottie AudioPlayer Slider".split(" "));
const DATA = ["data", "value", "url", "src", "items", "events", "points", "markers", "nodes", "columns", "name", "text", "date", "to", "children", "dateKey", "field"];

/** What a binding stands for: computed paths are followed down to the lists and fields they read. */
function source(v: unknown, computed: Computed | undefined, seen: Set<string> = new Set()): string[] {
  if (Array.isArray(v)) return v.some((x) => x && typeof x === "object") ? v.flatMap((x) => source(x, computed, seen)) : [];
  if (!v || typeof v !== "object") return [];
  const o = v as Obj;
  if (typeof o["@path"] === "string") {
    const p = o["@path"], c = computed?.[p];
    if (!c || seen.has(p)) return [p.replace(/^\//, "")];
    return source(c, computed, new Set([...seen, p]));
  }
  const call = String(o["@call"] ?? ""), a = (call ? o.args ?? {} : o) as Obj;
  if (call === "counted") return source(a.list, computed, seen); // the list with its number worked out: its entries are no data of their own
  const inner = Object.entries(a).flatMap(([, x]) => source(x, computed, seen));
  if (/^(group|daily|sum|avg)/.test(call)) return inner.map((s) => [s, a.by ?? a.date ?? "", a.field ?? ""].filter((x) => typeof x === "string").join(":"));
  return inner;
}

export type Seen = { screen: string; type: string; id: string; data: string };
/** Only what the screen draws: a component nothing points at is never seen. */
export function reachable(components: Comp[]): Comp[] {
  const byId = new Map(components.map((c) => [c.id, c])), out = new Set<Comp>();
  const follow = (v: unknown): void => { if (typeof v === "string") visit(byId.get(v)); else if (v && typeof v === "object") Object.values(v).forEach(follow); };
  const visit = (c: Comp | undefined) => { if (!c || out.has(c)) return; out.add(c); for (const k of ["child", "children", "tabs", "item", "trigger", "content", "header", "footer", "empty", "pages", "slides"]) follow(c[k]); };
  visit(byId.get("root"));
  return out.size ? [...out] : components;
}
export function visuals(app: unknown): Seen[] {
  const file = app as App;
  const out: Seen[] = [], computed = file.utopia?.data?.computed ?? file.utopia?.computed;
  const walk = (v: unknown, screen: string): void => {
    if (Array.isArray(v)) return v.forEach((x) => walk(x, screen));
    if (!v || typeof v !== "object") return;
    const c = v as Comp, item = c.item as Obj | undefined;
    if (VISUAL.has(c.component ?? "")) {
      const found = DATA.flatMap((k) => source(c[k], computed));
      out.push({ screen, type: c.component!, id: String(c.id ?? ""), data: [...new Set(found)].sort().join("+") || "fixed" });
    }
    for (const [k, type] of [["image", "Image"], ["avatar", "Avatar"]] as const) if (typeof item?.[k] === "string") out.push({ screen, type, id: `row_${k}`, data: item[k] as string });
    Object.values(v).forEach((x) => walk(x, screen));
  };
  const messages = file.messages;
  if (messages) for (const m of messages) { const s = m.createSurface ?? m.updateComponents; if (s) walk(reachable(s.components ?? []), s.surfaceId); }
  else walk(app, "-");
  return out;
}

/** The data of a visual, the same however it is drawn: a Ring and a Progress of done-of-all are one thing. */
const key = (s: Seen) => s.data === "fixed" ? `${s.type}:fixed` : s.data;
/** The forms a sum may take once its field is marked as not adding up (spec `sum: false`): rows counted per group, or per day. */
const counted = (k: string) => [k, k.replace(/:([^:+]+):([^:+]+)/g, "::$1"), k.replace(/:([^:+]+):[^:+]+/g, ":$1:")];
export const read = <T = unknown,>(file: string): T => JSON.parse(readFileSync(file, "utf8")) as T;
export const appIds = () => readdirSync("apps").filter((f) => f.endsWith(".utopia.json")).map((f) => f.slice(0, -".utopia.json".length)).sort();

/** The floor the test holds (test/visuals.test.ts): the data each app shows today. A reason in the exceptions file lets one app drop. */
export const FLOOR = "test/visuals.floor.json", EXCEPT = "test/visuals.except.json";
export const shows = (app: unknown): string[] => [...new Set(visuals(app).filter((s) => s.type !== "Slider").map(key))].sort();
/** The lists and fields behind a picture, without what a person typed or picked to narrow them: a list with one more filter chip is the same list. */
const pieces = (k: string) => { const all = k.split("+"), kept = all.filter((x) => !/^(ui\/(?!.*:)|settings\/|view\/desc$)/.test(x)); return kept.length ? kept : all; };
/** `now` still shows `was`: every list and field is there, and rows counted per day or group may have become an amount per day or group. */
export const still = (was: string, now: string) => pieces(was).every((x) => pieces(now).some((y) => x === y || (x.endsWith(":") && y.startsWith(x))));
export function lost(): string[] {
  const floor = read<Record<string, string[]>>(FLOOR), except = read<Record<string, string>>(EXCEPT);
  return Object.entries(floor).flatMap(([id, had]) => {
    if (except[id]) return [];
    const file = `apps/${id}.utopia.json`, has = new Set(existsSync(file) ? shows(read(file)) : []);
    return had.filter((k) => !counted(k).some((x) => [...has].some((y) => still(x, y)))).map((k) => `${id}: ${k} is no longer on any screen`);
  });
}
/** --write: raise the floor with what is shown now; it never lowers one by itself. */
function write() {
  const floor = existsSync(FLOOR) ? read<Record<string, string[]>>(FLOOR) : ({} as Record<string, string[]>);
  for (const id of appIds()) { const all = [...new Set([...(floor[id] ?? []), ...shows(read(`apps/${id}.utopia.json`))])].sort(); if (all.length) floor[id] = all; }
  writeFileSync(FLOOR, `{\n${Object.keys(floor).sort().map((id) => `${JSON.stringify(id)}: ${JSON.stringify(floor[id])}`).join(",\n")}\n}\n`);
}

if (process.argv[1]?.endsWith("visuals.mts") && process.argv.includes("--write")) write();
