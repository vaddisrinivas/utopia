// New widget (ADR 0060): from the catalog, built by hand, or asked of the assistant. Each way ends in the one checker; a widget reads another app only after the person allows it (and says so in plain words);
// nothing is saved before the person has seen it. The screen is apps/system/widgetnew.utopia.json; this is its state and the ops behind its buttons.
import { mayShow } from "@utopia/runtime/shut";
import { smallAI } from "@utopia/ai/brain";
import { library } from "@utopia/device/device";
import { widgetCatalog } from "@utopia/device/page";
import { chips, exampleDef, exampleFor, fromSentence, gridTiles, joinQuick } from "@utopia/device/widgetSpec";
import { build, custom, freeId, grants, LAYOUTS, pickSize, type Layout, type WidgetDef } from "@utopia/device/widgets";
import { ops, provide, system } from "../capabilities";
import { said, w } from "../strings/localize";
import { addWidget } from "./page";
import { lazyApp } from "./kit";
const app = lazyApp("widgetnew");

type Way = "build" | "";
let way: Way = "", draft: WidgetDef | null = null, err = "", size = "";
const reset = () => { way = ""; draft = null; err = ""; size = ""; };
const nameOf = (a: string) => library.get(a)?.name ?? a, one = <T>(on: unknown, x: T) => (on ? [x] : []);

provide("widgetnew", "The new-widget screen: which way is chosen, the catalog, the draft (a preview, in plain words what it reads, which apps still need allowing) and any problem", () => {
  const apps = [...new Set((draft?.sources ?? []).map((s) => s.app))], missing = draft ? apps.filter((a) => !grants.has(draft!.id, a)) : [];
  return {
    buildOn: way === "build", nextWay: way === "build" ? "" : "build", buildLabel: w(way === "build" ? "Back to ready-made widgets" : "Build it by hand"), showGrid: one(!draft && way !== "build", {}), showBuild: one(way === "build", {}), examples: chips(),
    tiles: gridTiles(),
    layouts: LAYOUTS.map((l) => ({ id: l, label: w(l[0].toUpperCase() + l.slice(1)) })),
    err: one(err, { msg: err }),
    draft: draft ? [{ json: JSON.stringify(draft), size: pickSize(draft, size), sizes: draft.sizes.map((s) => ({ id: s, label: s.toUpperCase(), variant: s === pickSize(draft, size) ? "primary" : "default" })), says: grants.says(draft, nameOf).map((line) => ({ line: w(line) })), missing: one(missing.length, { app: missing.join(","), label: `${w("Allow reading")} ${missing.map(nameOf).join(` ${w("and")} `)}` }), ok: !missing.length }] : [],
  };
}, { reset });
ops("widgetnew", {
  way: ["Choose how to make the widget: catalog, build or ask", "way:string", (a) => { way = a.way as Way; draft = null; err = ""; }],
  review: ["Preview a catalog widget before adding it", "id:string", (a) => { const c = widgetCatalog.find((x) => x.widget.id === a.id)?.widget; draft = exampleDef(String(a.id)) ?? { ...c!, id: freeId(c!.id) }; err = ""; size = ""; }], size: ["Pick the size the preview shows", "size:string", (a) => { size = String(a.size); }],
  build: ["Preview a widget built by hand from an app, what to read and a layout", "title:string app:string paths:string layout:string", (a) => {
    err = "";
    draft = build({ title: String(a.title).trim(), layout: a.layout as Layout, sources: [{ app: String(a.app).trim(), paths: String(a.paths).split(",").map((p) => `/${p.trim().replace(/^\//, "")}`).filter((p) => p !== "/") }] });
  }],
  ask: ["Describe a widget in one sentence (the assistant fills a small spec, checked before it is shown), or paste a shared widget's JSON", "prompt:string", async (a) => {
    err = ""; draft = null; size = "";
    try {
      const ai = smallAI();
      if (!ai) return void ((draft = exampleFor(String(a.prompt)) ?? null) || (err = w("No assistant is set up: pick an example, add one in Settings, or build the widget by hand.")));
      const sources = library.all().filter((p) => mayShow(p.utopia.id, "ai")).map((p) => ({ app: p.utopia.id, paths: Object.keys(library.data(p.utopia.id) ?? {}).filter((k) => !/^(ui|draft|view|\$)/.test(k)).map((k) => `/${k}`) })).filter((s) => s.paths.length).slice(0, 12);
      const r = await fromSentence(ai, String(a.prompt), "yours", sources); // the person allows each app on the preview; the checker still refuses anything unknown
      if (r.ok) draft = r.widget; else err = w(r.text);
    } catch { err = w("The assistant couldn't answer: try again, or build it by hand."); }
  }],
  allow: ["Allow the draft widget to read an app", "app:string", (a) => { if (draft) for (const x of String(a.app).split(",")) grants.set(draft.id, x, true); }],
  save: ["Save the draft widget and add it to Home's page; a problem comes back as a banner list", "", () => {
    try { if (draft) { const d = custom.save(draft); addWidget("yours", d); joinQuick(d); } } catch (e) { return [{ msg: said(e, false) }]; }
    return [];
  }, "array"],
});
export const widgetnew = system("widgetnew", app);
