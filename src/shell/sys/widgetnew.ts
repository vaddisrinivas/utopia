// New widget (ADR 0060): from the catalog, built by hand, or asked of the assistant. Each way ends in the one checker; a widget reads another app only after the person allows it (and says so in plain words);
// nothing is saved before the person has seen it. The screen is apps/system/widgetnew.utopia.json; this is its state and the ops behind its buttons.
import app from "../../../apps/system/widgetnew.utopia.json";
import { smallAI } from "../../../packages/ai/brain";
import { library } from "../../../packages/device/device";
import { widgetCatalog } from "../../../packages/device/page";
import { assistantBrief, build, custom, fromAssistant, grants, LAYOUTS, type Layout, type WidgetDef } from "../../../packages/device/widgets";
import { ops, provide, system } from "../capabilities";
import { w } from "../strings/localize";
import { addWidget } from "./page";

type Way = "catalog" | "build" | "ask" | "";
let way: Way = "", draft: WidgetDef | null = null, err = "";
const reset = () => { way = ""; draft = null; err = ""; };
const nameOf = (a: string) => library.get(a)?.name ?? a, one = <T>(on: unknown, x: T) => (on ? [x] : []);

provide("widgetnew", "The new-widget screen: which way is chosen, the catalog, the draft (a preview, in plain words what it reads, which apps still need allowing) and any problem", () => {
  const apps = [...new Set((draft?.sources ?? []).map((s) => s.app))], missing = draft ? apps.filter((a) => !grants.has(draft!.id, a)) : [];
  return {
    catalogOn: way === "catalog", buildOn: way === "build", askOn: way === "ask", showCatalog: one(way === "catalog", {}), showBuild: one(way === "build", {}), showAsk: one(way === "ask", {}),
    catalog: widgetCatalog.map((c) => ({ id: c.widget.id, title: c.widget.title, about: c.about, label: `${w("Review")} ${c.widget.title}` })),
    layouts: LAYOUTS.map((l) => ({ id: l, label: w(l[0].toUpperCase() + l.slice(1)) })),
    err: one(err, { msg: err }),
    draft: draft ? [{ json: JSON.stringify(draft), size: draft.sizes[0], says: grants.says(draft, nameOf).map((line) => ({ line: w(line) })), missing: missing.map((a) => ({ app: a, label: `${w("Allow reading")} ${nameOf(a)}` })), ok: !missing.length }] : [],
  };
}, { reset });
ops("widgetnew", {
  way: ["Choose how to make the widget: catalog, build or ask", "way:string", (a) => { way = a.way as Way; draft = null; err = ""; }],
  review: ["Preview a catalog widget before adding it", "id:string", (a) => { draft = { ...widgetCatalog.find((c) => c.widget.id === a.id)!.widget }; err = ""; }],
  build: ["Preview a widget built by hand from an app, what to read and a layout", "title:string app:string paths:string layout:string", (a) => {
    err = "";
    draft = build({ title: String(a.title).trim(), layout: a.layout as Layout, sources: [{ app: String(a.app).trim(), paths: String(a.paths).split(",").map((p) => `/${p.trim().replace(/^\//, "")}`).filter((p) => p !== "/") }] });
  }],
  ask: ["Ask the assistant for a widget and preview what it wrote (checked before it is shown)", "prompt:string", async (a) => {
    err = ""; draft = null;
    try {
      const ai = smallAI();
      if (!ai) return void (err = w("No assistant is set up: add one in Settings, or build the widget by hand."));
      const sources = library.all().map((p) => ({ app: p.utopia.id, paths: Object.keys(library.data(p.utopia.id) ?? {}).filter((k) => !/^(ui|draft|view|\$)/.test(k)).map((k) => `/${k}`) })).filter((s) => s.paths.length).slice(0, 12);
      const reply = await ai.reply([{ role: "user", content: `${assistantBrief(sources)}\nWhat the person wants: ${a.prompt}` }], "low", "You write widget JSON only.");
      const r = fromAssistant(reply, () => true); // the person allows each app on the preview; the checker still refuses anything unknown
      if (r.ok) draft = r.widget; else err = w(r.text);
    } catch { err = w("The assistant couldn't answer: try again, or build it by hand."); }
  }],
  allow: ["Allow the draft widget to read an app", "app:string", (a) => { if (draft) grants.set(draft.id, String(a.app), true); }],
  save: ["Save the draft widget and add it to Home's page; a problem comes back as a banner list", "", () => {
    try { if (draft) addWidget("yours", custom.save(draft)); } catch (e) { return [{ msg: (e as Error).message }]; }
    return [];
  }, "array"],
});
export const widgetnew = system("widgetnew", app);
