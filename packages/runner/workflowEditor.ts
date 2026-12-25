/**
 * The visual workflow editor page: runs inside an Embed (offline, in a sandbox) and talks to the Workflows app through window.utopia
 * (packages/runtime/bridge.ts). It opens a workflow from `/$apps/$yaml`, edits it as Blockly blocks (model.ts) and applies it with the app's
 * own `applyYaml` action, so the YAML box, the engine and this editor all read and write the same automation. Layout goes under `ui`.
 */
import { newId } from "@utopia/util/id";
import * as Blockly from "blockly/core";
import * as En from "blockly/msg/en";
import { fromAutomation as engine } from "@utopia/runner/automation";
import { parseText, toYaml } from "@utopia/blocks/yaml";
import { COLOUR, RAW, SPECS, fingerprint, fromAutomation, holes, toAutomation, type Spec } from "@utopia/blocks/workflows/model";

declare global { interface Window { utopia: { get(p: string): Promise<any>; set(p: string, v: unknown): Promise<null>; run(a: string, args?: object): Promise<null> } } }
const U = window.utopia, $ = (id: string) => document.getElementById(id)!;
const label = (n: string) => n.replace(/_/g, " ");

/** A block definition from a model spec: its title, then each hole as a labelled field or statement stack. */
function define(s: Spec) {
  const hs = holes(s.tpl), n = s.group === "root" ? 0 : 1;
  const args = hs.map((h) => h.kind === "@" ? { type: "input_statement", name: h.name, check: h.tag }
    : s.opts?.[h.name] ? { type: "field_dropdown", name: h.name, options: s.opts[h.name]!.map((o) => [o, o]) } : { type: "field_input", name: h.name, text: s.def?.[h.name] ?? "" });
  return {
    type: s.type, colour: s.group === "root" ? COLOUR.root : RAW.includes(s) ? 0 : COLOUR[s.group], tooltip: "", inputsInline: false,
    message0: [s.title, ...hs.map((h, i) => `${h.kind === "@" || hs.length > 1 ? label(h.name) : ""} %${i + 1}`)].join(" ").trim(), args0: args,
    ...(n ? { previousStatement: s.group, nextStatement: s.group } : {}),
  };
}
Blockly.setLocale(En as never);
Blockly.common.defineBlocksWithJsonArray([...SPECS, ...RAW].map(define));

const cat = (name: string, group: string, colour: number) => ({ kind: "category", name, colour, contents: SPECS.filter((s) => s.group === group).map((s) => ({ kind: "block", type: s.type })).concat([{ kind: "block", type: `raw_${group}` }] as never) });
const toolbox = { kind: "categoryToolbox", contents: [cat("When", "trigger", COLOUR.trigger!), cat("Only if", "condition", COLOUR.condition!), cat("Then", "action", COLOUR.action!), { kind: "category", name: "Choose option", colour: COLOUR.option, contents: [{ kind: "block", type: "o_when" }] }] };

// `media` is empty, not Blockly's own web address, and there are no trashcan or zoom buttons: their icons are a sprite fetched from the web, and the page is offline. The tick of a picked menu item is drawn by the page's own style (wheel and pinch zoom; drag a block to the toolbox to delete it)
const ws = Blockly.inject($("ws"), { toolbox, media: "data:,", sounds: false, trashcan: false, zoom: { controls: false, wheel: true, pinch: true, startScale: 0.9 }, move: { scrollbars: true, drag: true, wheel: true }, grid: { spacing: 24, length: 2, snap: true } } as never);
new ResizeObserver(() => Blockly.svgResize(ws)).observe($("ws"));

const say = (text: string, bad = false) => { const e = $("msg"); e.textContent = text; e.className = bad ? "bad" : ""; };
const state = () => Blockly.serialization.workspaces.save(ws) as any;

/** The workflow as shown now: its blocks as an automation, given an id of its own once it has a name (the id is how a later save finds it, so two of one name stay two). */
function current(): Record<string, any> {
  const a = toAutomation(state());
  if (a.alias && !a.id) { a.id = newId(); ws.getTopBlocks().find((b) => b.type === "automation")?.setFieldValue(a.id, "id"); }
  return a;
}
let busy = false;
const check = () => {
  if (busy) return;
  const a = toAutomation(state());
  if (!a.triggers) return say("Add a trigger under When.");
  try { engine(a as never); say("Looks good. Apply to save it."); } catch (e) { say((e as Error).message, true); }
};
ws.addChangeListener((e) => { if (!e.isUiEvent) check(); });

function show(a: Record<string, any>) {
  busy = true;
  try {
    const saved = a.ui?.blocks && a.ui.hash === fingerprint(a);
    ws.clear();
    Blockly.serialization.workspaces.load(saved ? a.ui.blocks : fromAutomation(a), ws);
  } finally { busy = false; }
  check();
}

let have: Record<string, any>[] = [];
const NEW = "";
async function refresh(pick?: string) {
  try { const t = await U.get("/$apps/$yaml"); const v = typeof t === "string" && t.trim() ? parseText(t) : []; have = (Array.isArray(v) ? v : [v]).filter((x): x is Record<string, any> => !!x && typeof x === "object"); } catch { have = []; }
  const sel = $("open") as HTMLSelectElement;
  sel.innerHTML = "";
  sel.add(new Option("New workflow", NEW));
  have.forEach((a, i) => sel.add(new Option(a.alias ?? a.name ?? a.id ?? `Workflow ${i + 1}`, String(i))));
  const at = pick === undefined ? -1 : have.findIndex((a) => a.id === pick);
  sel.value = at < 0 ? NEW : String(at);
}
const blank = () => ({ alias: "New workflow", id: "", triggers: [{ trigger: "state", event: "added" }], actions: [{ action: "notify", data: { message: "{title}" } }] });
($("open") as HTMLSelectElement).onchange = (e) => { const v = (e.target as HTMLSelectElement).value; show(v === NEW ? blank() : have[+v]!); };

($("apply") as HTMLButtonElement).onclick = async () => {
  const a = current();
  try {
    if (!a.triggers) throw new Error("Add a trigger under When.");
    if (!a.id) throw new Error("Give the workflow a name first.");
    engine(a as never);
    await U.set("/draft/yaml", toYaml({ ...a, ui: { hash: fingerprint(a), blocks: state() } }));
    await U.run("applyYaml");
    await new Promise((r) => setTimeout(r, 600)); // the app reads the text on its next beat; then it says what's wrong, if anything
    const err = await U.get("/yamlErr");
    if (err) say(String(err), true);
    else { say("Applied."); await refresh(a.id); }
  } catch (e) { say((e as Error).message, true); }
};

void refresh().then(() => show(blank()));
