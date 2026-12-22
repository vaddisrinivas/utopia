// A widget as a small spec (WID1): the model fills this zod shape (a strict JSON Schema holds it, like packages/ai/specfirst.ts), `compose` expands it into the
// WidgetDef the one checker (widgets.ts) judges, and the same def draws the phone widget, the Home tile and the watch tile. Buttons run app actions through
// the quick-action path (quick.ts runQuick: same ops, same data store, no app launch). No model runs when a widget refreshes.
import { z } from "zod";
import examples from "./widgetExamples.json";
import { WIDGET_SIZES, type WidgetButton, type WidgetDef } from "@utopia/spec/src/format";
import type { AI } from "@utopia/ai/ai";
import { addQuick, askOf, quick, runQuick } from "./quick";
import { checkWidget, shareIn } from "./widgets";

export const KINDS = ["counter", "tasks", "countdown", "ring", "chart"] as const;
const Read = z.object({ app: z.string(), path: z.string().regex(/^\//), label: z.string().optional() }).strict();
const Button = z.object({ label: z.string().min(1).max(24), app: z.string(), action: z.string(), args: z.record(z.string(), z.string()).optional(), confirm: z.boolean().optional() }).strict();
export const WidgetSpec = z.object({
  title: z.string().min(1).max(40),
  kind: z.enum(KINDS),
  reads: z.array(Read).min(1).max(6),
  goal: z.number().positive().nullable().default(null),
  button: Button.nullable().default(null),
  look: z.object({ radius: z.number().optional(), pad: z.number().optional(), accent: z.string().optional(), tint: z.enum(["wallpaper", "none"]).optional() }).strict().nullable().default(null),
  art: z.enum(["glass", "plane"]).nullable().default(null),
  sizes: z.array(z.enum(WIDGET_SIZES)).min(1).default(["s", "m"]),
  aiPerDay: z.number().int().min(1).max(100).nullable().default(null),
}).strict();
export type WidgetSpec = z.infer<typeof WidgetSpec>;
export const specJsonSchema = () => z.toJSONSchema(WidgetSpec, { io: "input" }) as Record<string, unknown>;

/** Small drawings (the Svg part, drawn with the widget's numbers): a glass that fills to `{{y}}`, a plane over a dashed route. Plain markup, no script. */
const GLASS = `<svg viewBox="0 0 60 80" xmlns="http://www.w3.org/2000/svg"><defs><clipPath id="g"><path d="M8 6h44l-6 66H14z"/></clipPath></defs><g clip-path="url(#g)"><rect x="0" y="{{y}}" width="60" height="80" fill="#38bdf8"/><rect x="0" y="{{y}}" width="60" height="3" fill="#7dd3fc"/></g><path d="M8 6h44l-6 66H14z" fill="none" stroke="#64748b" stroke-width="3" stroke-linejoin="round"/></svg>`;
const PLANE = `<svg viewBox="0 0 120 60" xmlns="http://www.w3.org/2000/svg"><path d="M6 52C30 8 80 8 108 30" fill="none" stroke="#94a3b8" stroke-width="2.5" stroke-dasharray="3 6" stroke-linecap="round"/><circle cx="6" cy="52" r="4" fill="#4f46e5"/><path d="M108 30l-14-3 3 6-9 7 4 3 8-5 4 5 4-1-2-9z" fill="#4f46e5"/></svg>`;
const id = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "widget";
import { cap as capText } from "@utopia/util/text";
const cap = (s: string) => capText(s.replace(/[-_]/g, " "));

/** The spec as a widget. Each read is mounted at `/<app><path>`; `own` is the app a lone-source widget belongs to (named only for the button check). */
export function compose(s: WidgetSpec, _own?: string): WidgetDef {
  const ptr = (r: { app: string; path: string }) => `/${r.app}${r.path}`, [first] = s.reads, name = (r: (typeof s.reads)[number]) => r.label ?? cap(r.path.split("/").pop() ?? r.path);
  const stats = s.reads.map((r, i) => ({ id: `s${i}`, component: "Stat", label: name(r), value: { "@path": ptr(r) }, width: 168 })); // a Stat sizes its number to its own width: a fixed width keeps the number the same size in every tile
  const body: WidgetDef["components"] =
    s.kind === "tasks" ? [{ id: "l", component: "List", children: { componentId: "r", path: ptr(first) } }, { id: "r", component: "Row", children: ["rk", "rt"] }, { id: "rk", component: "Text", text: "○" }, { id: "rt", component: "Text", text: { "@path": "title" } }, ...stats.slice(1).map((x) => ({ ...x, from: "m" }))]
    : s.kind === "countdown" ? [...(s.art === "plane" ? [{ id: "pl", component: "Svg", svg: PLANE, width: 120, height: 48 }] : []), { id: "dd", component: "Stat", label: "Days to go", value: { "@call": "daysBetween", args: { from: { "@call": "today", args: {} }, to: { "@path": ptr(first) } } } }, { id: "cl", component: "Countdown", to: { "@path": ptr(first) }, label: name(first), from: "xl" }, ...s.reads.slice(1).map((r, i) => ({ id: `s${i + 1}`, component: "Text", text: { "@call": "formatString", args: { value: `${name(r)}: \${${ptr(r)}}` } } }))]
    : s.kind === "ring" ? [{ id: "g", component: "Ring", value: { "@call": "percent", args: { value: { "@path": ptr(first) }, total: s.goal ?? 100 } }, max: 100, size: 48 }, stats[0], ...stats.slice(1).map((x) => ({ ...x, from: "m" }))]
    : s.kind === "chart" ? [{ id: "p", component: "Plot", variant: "line", data: { "@path": ptr(first) } }, ...stats.slice(1).map((x) => ({ ...x, from: "m" }))]
    : s.goal ? [(s.art === "glass" ? { id: "gr", component: "Svg", svg: GLASS, width: 36, height: 48, values: { y: { "@call": "sub", args: { a: 72, b: { "@call": "mul", args: { a: 0.66, b: { "@call": "percent", args: { value: { "@path": ptr(first) }, total: s.goal } } } } } } } } : { id: "gr", component: "Ring", value: { "@call": "percent", args: { value: { "@path": ptr(first) }, total: s.goal } }, max: 100, size: 48 }), ...stats]
    : stats.map((x, i) => (i ? { ...x, from: "m" } : x));
  const ids = body.filter((c) => /^(s\d|l|dd|pl|cl|g|gr|p)$/.test(c.id)).map((c) => c.id);
  const btn = s.button ? [{ id: "b0", component: "Button", child: "b0t", action: { event: { name: "btn0" } } }, { id: "b0t", component: "Text", text: s.button.label }] : [];
  const w: WidgetDef = {
    id: id(s.title), title: s.title, sizes: s.sizes, refresh: "change", sources: s.reads.reduce<WidgetDef["sources"]>((a, r) => { const x = a!.find((y) => y.app === r.app); x ? x.paths.push(r.path) : a!.push({ app: r.app, paths: [r.path] }); return a; }, []),
    components: [{ id: "root", component: "Column", align: "start", children: [...ids, ...(btn.length ? ["b0"] : [])] }, ...body, ...btn], // the title is the widget's own header, not a part
  };
  if (s.button) { const { label, app, action, args, confirm } = s.button; w.buttons = [{ label, app, action, ...(args && { args }), ...(confirm && { confirm }) }]; w.actions = ["btn0"]; }
  if (s.look) w.look = Object.fromEntries(Object.entries(s.look).filter(([, v]) => v != null));
  if (s.aiPerDay) w.ai = { perDay: s.aiPerDay };
  return w;
}

/** The brief the model gets: the schema and the apps it may read. One retry with the first problem; no code, no model at refresh time. */
export async function fromSentence(ai: AI, sentence: string, own: string, apps: { app: string; paths: string[] }[] = []): Promise<{ ok: true; spec?: WidgetSpec; widget: WidgetDef } | { ok: false; text: string }> {
  if (sentence.trim().startsWith("{")) return shareIn(sentence); // a shared widget pasted into the same box
  const sys = `Fill ONE widget spec as JSON matching this JSON Schema, nothing else: ${JSON.stringify(specJsonSchema())}. kind: counter (a number, +button), tasks (a list), countdown (days to a date), ring (progress to goal), chart. reads may span several apps. A button runs an action of one of the apps it reads. Apps: ${apps.map((a) => `${a.app} (${a.paths.join(", ")})`).join("; ") || "any"}.`;
  let problem = "";
  for (let i = 0; i < 2; i++) {
    const reply = await ai.reply([{ role: "user", content: `${sentence}${problem ? `\nYour last answer was refused: ${problem}` : ""}` }], "low", sys);
    try {
      const m = /```(?:json)?\s*([\s\S]*?)```/.exec(reply), spec = WidgetSpec.parse(JSON.parse((m ? m[1] : reply).trim())), widget = compose(spec, own), c = checkWidget(widget, { own, granted: () => true });
      if (c.ok) return { ok: true, spec, widget: c.widget };
      problem = c.text;
    } catch (e) { problem = e instanceof z.ZodError ? `${e.issues[0].path.join(".") || "spec"}: ${e.issues[0].message}` : "not valid JSON"; }
  }
  return { ok: false, text: `The assistant's widget wasn't valid (${problem}): try again or build it by hand.` };
}

// --- the tap: a button runs its app's action; `confirm` needs a second tap within CONFIRM_MS, like Claude's "Tap again" but the wording is ours ---
export const CONFIRM_MS = 5000;
export type TapResult = { ok: boolean; text: string; pending?: true };
export function tapper() {
  const armed = new Map<string, number>(), done = new Set<() => void>();
  return {
    /** Fired after a button ran, so the phone widget, Home tile and watch tile redraw from the changed data. */
    onDone: (f: () => void) => (done.add(f), () => void done.delete(f)),
    async tap(w: WidgetDef, i: number, now = Date.now()): Promise<TapResult> {
      const b: WidgetButton | undefined = w.buttons?.[i];
      if (!b) return { ok: false, text: "No such button." };
      const k = `${w.id}:${i}`;
      if (b.confirm && !((armed.get(k) ?? 0) + CONFIRM_MS > now && armed.has(k))) return (armed.set(k, now), { ok: true, text: `Tap again: ${b.label}`, pending: true });
      armed.delete(k);
      const r = await runQuick({ key: k, label: b.label, ask: askOf(`${b.app}/${b.action}`, undefined, b.args) });
      done.forEach((f) => f());
      return { ok: r.ok, text: r.text };
    },
  };
}

/** A saved widget's buttons join the Quick actions widget (actionWidget.ts): tap, the app's op, the data store, a redraw. Once per label. */
export const joinQuick = (w: WidgetDef) => { for (const b of w.buttons ?? []) if (!quick().some((q) => q.label === b.label)) addQuick(askOf(`${b.app}/${b.action}`, undefined, b.args), b.label); };

// --- ready-made widgets: data (widgetExamples.json) the Describe box's chips and the grid use; each is a spec, so one with no model configured builds deterministically ---
export type Example = { id: string; chip: string; tile: string; spec: unknown; sample: Record<string, unknown> };
export const EXAMPLES = examples as Example[];
/** An example as a widget with its sample data (a preview only; nothing of it is saved). */
export const exampleDef = (id: string): WidgetDef | undefined => { const e = EXAMPLES.find((x) => x.id === id); return e && { ...compose(WidgetSpec.parse(e.spec)), sample: e.sample }; };
/** A gallery tile is one press target, so nothing inside may be a button (a button in a button is invalid): buttons are drawn as their label and a Stat shows its sample number as plain text (a bound Stat is tappable). The real ones work once the widget is placed. */
const flat = (d: WidgetDef): WidgetDef => {
  const at = (path: string) => path.split("/").filter(Boolean).reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], d.sample);
  const label = (b: unknown) => String((d.components.find((x) => x.id === (b as { child?: string }).child) as { text?: unknown } | undefined)?.text ?? "");
  return { ...d, components: d.components.map((c) => {
    const v = (c as { value?: { "@path"?: string } }).value?.["@path"];
    return c.component === "Button" ? { id: c.id, component: "Text", text: label(c), variant: "h2" } : c.component === "Stat" && v !== undefined && at(v) !== undefined ? { ...c, value: String(at(v)) } : c;
  }) };
};
/** The ready-made examples as gallery tiles (json, the frame size each is drawn at, a name). Only widgets with sample data: a gallery never shows "No data yet". */
export const gridTiles = (): { id: string; title: string; json: string; size: string }[] => EXAMPLES.map((e) => { const d = exampleDef(e.id)!; return { id: e.id, title: d.title, json: JSON.stringify(flat(d)), size: e.tile }; });
/** The example a sentence is closest to by its words (used when no assistant is set up); undefined when none shares a word. */
export function exampleFor(sentence: string): WidgetDef | undefined {
  const words = (t: string) => new Set(t.toLowerCase().match(/[a-z]{3,}/g) ?? []), mine = words(sentence);
  const best = EXAMPLES.map((e) => ({ e, n: [...words(`${e.chip} ${e.id} ${(e.spec as { title: string }).title}`)].filter((x) => mine.has(x)).length })).sort((a, b) => b.n - a.n)[0];
  return best?.n ? exampleDef(best.e.id) : undefined;
}
/** The examples as chips (`columns` in the screen wraps them to the width). */
export const chips = () => EXAMPLES.map((e) => ({ id: e.id, label: e.chip }));
