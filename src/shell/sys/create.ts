import * as Clipboard from "expo-clipboard";
import { toast } from "../../renderer/ui";
import { changes } from "../../../packages/runtime/about";
import { DEVICE, generate, onDevice, Talk } from "../../../packages/ai/ai";
import { markStep, noSetupPath, type NoSetupPath } from "../../../packages/ai/deviceModel";
import type { Spec } from "../../../packages/ai/specedit";

import { WHY, review } from "../../../packages/ai/aiedit";
import { PRESET_BASE, catalog } from "../../../packages/device/bundled";
import { library, type Listing } from "../../../packages/device/device";
import { byFamily } from "../../../packages/device/families";
import type { UtopiaPackage } from "../../../packages/runtime/package";
import { fixRequest, parseReply, promptText, type Parsed } from "../create/reply";
import { ops, provide, system } from "../capabilities";
import { take } from "../incoming";
import { nm, w } from "../strings/localize";
import { tell } from "../undo";
import { one, tile, lazyApp } from "./kit";
import { getAndOpen, have } from "./nav";
const app = lazyApp("create");

type S = { draft?: UtopiaPackage; was?: UtopiaPackage; said: string[]; status: string; error: string; talk: Talk | null; diff: string[]; chat: boolean; blank: boolean; family: string; got?: Parsed; text: string; /** the spec the draft was built from (follow-ups edit it) */ spec?: Spec; /** a spec waiting for the person's OK before anything is built */ pend?: { spec: Spec; asked: string; done: (s: Spec | null) => void } };
const fresh = (p: Record<string, string> = {}): S => { // `?base=id` remixes an installed app, `?d=` starts from an idea, `?fix=` from problems to fix
  const was = p.base ? library.get(p.base) ?? undefined : undefined;
  return { draft: was, was, said: [], status: "", error: "", talk: null, diff: [], chat: false, blank: !!(p.d || p.base || p.fix), family: "", text: p.d ?? (p.fix ? `Fix these problems, changing as little as possible:\n${p.fix}` : "") };
};
let nsp: NoSetupPath = { path: "none", downloadMB: 0, limits: [] }; // what this device can do with no key (K24)
const detect = async () => { const gpu = !!(globalThis as { navigator?: { gpu?: unknown } }).navigator?.gpu; nsp = noSetupPath({ webgpu: gpu, native: !!(await onDevice().catch(() => "")) && !gpu }); };
let s = fresh(), all: Listing[] = []; // the screen's state; the catalog's apps for templates
const ideas = () => [w("A habit tracker with streaks and a heatmap"), w("Split trip costs with friends"), w("A recipe box with photos and a shopping list"), w("Plant watering reminders"), w("A reading log with a yearly goal ring")];
const text = (t: string) => ({ text: t });
const copy = (t: string | Promise<string>, said: string) => Promise.resolve(t).then((v) => Clipboard.setStringAsync(v)).then(() => toast(said));
/** Loaded when a spec reaches the confirm screen (generate has already fetched it), so the entry does not carry the family catalog. */
let SE: typeof import("../../../packages/ai/specedit") | undefined;
const BASES: Record<string, string> = PRESET_BASE ?? {}; // the web build has no presets bundled (bundled.web.ts): undefined there, as ways.ts knows
const rank = (p: Listing) => (BASES[p.utopia.id] || Object.values(BASES).includes(p.utopia.id) ? 0 : 1); // apps that have other ways come first
const install = (pkg: UtopiaPackage) => {
  if (library.aiUrl() === DEVICE) markStep("installed");
  if (s.was) library.keep(s.was.utopia.id, WHY); // the working version is kept before anything replaces it, even when its rev didn't move
  take({ pkg, why: s.was ? WHY : undefined }, "replace", "push"); // an id you already have asks first; Cancel comes back to the draft
};
const send = async (msg: string) => {
  const ai = library.ai(), m = msg.trim();
  if (!ai || !m || s.status || s.pend) return;
  const asked = s.talk ? `${s.said.join("\n")}\n${[s.talk.say, ...s.talk.ask].join(" ")}\nAnswer: ${m}` : m; // an answer carries the question it answers
  s = { ...s, error: "", talk: null, said: [...s.said, m] };
  try { let spec = s.spec;
    const next = await generate(ai, asked, s.draft, (status) => (s.status = status, tell()), { intent: true, spec: s.draft ? s.spec : undefined, probe: (await import("../../../packages/ai/selfcheck")).probeNotes, onSpec: (sp) => (spec = sp), confirm: async (sp: Spec) => { SE = await import("../../../packages/ai/specedit"); return new Promise<Spec | null>((done) => { s.status = ""; s.pend = { spec: sp, asked, done }; tell(); }); } }); // confirm: the build waits for the confirm screen's buttons
    if (library.aiUrl() === DEVICE) markStep("draft");
    s = { ...s, diff: s.draft ? changes(s.draft, next) : [], draft: next, spec: next === s.draft ? s.spec : spec };
  } catch (e) {
    if (e instanceof Talk) s.talk = e;
    else s.error = (e as Error).message;
  } finally {
    s.status = ""; s.pend = undefined;
  }
};

/** `/create?d=…&base=…&fix=…`: make an app by talking (every message builds or refines the draft, shown live; install when it's right), from a template, or with any chatbot when there is no key. */
provide("create", "Make an app: the templates, the conversation with the draft and its live preview, or the paste-from-any-chatbot path", () => {
  const ai = library.ai(), { draft, was, got } = s, look = draft ? review(draft, was) : undefined, groups = byFamily(all), group = groups.find((g) => g.family.id === s.family), pkg = got?.pkg;
  const list = (items: string[]) => items.map((t) => text(`• ${t}`));
  return {
    templates: one(!s.blank, {
      pickNote: one(!group, {}),
      families: group ? [] : groups.map(({ family: f, apps }) => ({ id: f.id, icon: f.icon, label: w(f.label) })),
      group: one(group, { label: group ? w(group.family.label) : "", apps: [...(group?.apps ?? [])].sort((a, b) => rank(a) - rank(b)).slice(0, 40).map((p) => ({ id: p.utopia.id, name: nm(p), sub: p.description ? w(p.description) : "", have: library.get(p.utopia.id) ? w("Open") : w("Get"), ...tile(p as never) })) }),
    }),
    gate: one((s.blank || !group) && !s.chat && !ai, { device: one(nsp.path !== "none", { note: [nsp.downloadMB ? w("Or use this device's own AI: about {mb} MB downloaded once.", { mb: nsp.downloadMB }) : w("Or use this device's own AI: nothing to download."), ...nsp.limits.map((l) => `${l}.`)].join(" ") }) }),
    bot: one(s.blank && s.chat, {
      title: draft ? w("What should change in {name}?", { name: draft.name }) : w("What should it do?"), placeholder: draft ? w("“add a weekly chart”, “make it green”…") : w("Describe the app"),
      message: got?.message ? [text(got.message)] : [],
      errors: got?.errors.length ? [{ head: w(got.errors.length === 1 ? "The app can't be installed yet. One problem:" : "The app can't be installed yet. {n} problems:", { n: got.errors.length }), lines: list(got.errors) }] : [],
      warnings: pkg && got.warnings.length ? [{ head: w("It works, but worth a look:"), lines: list(got.warnings) }] : [],
      fix: one(got?.errors.length || (pkg && got.warnings.length), {}),
      preview: one(pkg, { app: JSON.stringify(pkg), label: w("Install {name}", { name: pkg?.name }) }),
      back: one(ai, {}), addKey: one(!ai, {}),
    }),
    confirm: one(s.pend && s.blank, s.pend && SE ? SE.confirmView(s.pend.spec, s.pend.asked, w) : {}),
    talk: one((s.blank || !group) && !s.chat && ai, {
      start: one(!s.said.length, { title: draft ? w("What should change in {name}?", { name: draft.name }) : w("What should it do?"), note: w("Describe it, then keep talking to change it. Using {name}.", { name: ai?.name }) + (ai?.small ? " " + w("Simple apps only (a list, log, checklist or counter).") : ""), ideas: draft ? [] : ideas().map((t) => ({ text: t })) }),
      said: s.said.map(text), status: one(s.status, text(s.status)), error: one(s.error, text(s.error)),
      talk: one(s.talk, { say: s.talk?.say, ask: list(s.talk?.ask ?? []), options: (s.talk?.options ?? []).map((o) => ({ name: o.name, label: `${o.name}: ${o.tradeoff}` })), notAFit: one(s.talk?.notAFit, text(w("A plain list or a reminder may be enough."))) }),
      diff: (s.diff).map(text), asks: one(look?.asks.length, text(w("It now asks for: {list}", { list: look?.asks.join(", ") }))), problem: one(look?.problems.length, text(look?.problems[0] ?? "")),
      before: one(was && draft, { app: JSON.stringify(was) }), preview: one(draft, { app: JSON.stringify(draft), with: was ? w("With your change") : "" }),
      install: one(draft && !s.status && !look?.problems.length, { label: was ? w("Approve these changes to {name}", { name: draft?.name }) : w("Install {name}", { name: draft?.name }) }),
      bot: one(!s.status, {}),
    }),
  };
}, { reset: (p) => void (s = fresh(p)), warm: () => (markStep("gate"), Promise.all([catalog().then((x) => void (all = x)), detect()]).then(() => undefined)) });
ops("create", {
  blank: ["Start from nothing instead of a template", "", () => void (s.blank = true)],
  family: ["Show one family of templates (empty: all families)", "id:string", (a) => void (s.family = String(a.id ?? ""))],
  get: ["Open a template's app, getting it first if you don't have it", "id:string", async (a) => {
    const p = all.find((x) => x.utopia.id === a.id);
    if (!p) return;
    await getAndOpen(p);
  }],
  change: ["Change a template's app with AI: start the conversation from it", "id:string", async (a) => {
    const p = all.find((x) => x.utopia.id === a.id);
    if (!p) return;
    await have(p);
    s = { ...fresh({ base: p.utopia.id }) };
  }],
  device: ["Use this device's own AI (no key, no server); undo by adding a key in Settings", "", async () => { await detect(); if (nsp.path === "none") return toast(w("This device has no built-in AI. Add a key or use any chatbot.")); markStep("chosen"); library.setAiUrl(DEVICE); }],
  chatbot: ["Use any chatbot (no key), or go back to your key", "on:boolean", (a) => void (s.chat = !!a.on)],
  confirmEdit: ["On the confirm screen: change the spec (remove a field, add a suggested one, rename, other family)", "kind:string arg:string", (a) => void (s.pend && (s.pend = { ...s.pend, spec: SE!.editSpec(s.pend.spec, String(a.kind ?? ""), String(a.arg ?? "")) }))],
  confirmDone: ["On the confirm screen: build from the spec (ok) or drop it, leaving the box as if unsent", "ok:boolean", (a) => { const p = s.pend; s.pend = undefined; if (!a.ok) s.said = s.said.slice(0, -1); p?.done(a.ok ? p.spec : null); }],
  send: ["Say what the app should do, or answer a question; the draft builds or changes", "text:string", (a) => send(String(a.text ?? ""))],
  install: ["Install the draft (or the pasted chatbot's app); an id you already have asks first", "", () => { const pkg = s.chat ? s.got?.pkg : s.draft; if (pkg) install(pkg); }],
  prompt: ["Copy the prompt to paste into any chatbot", "idea:string", (a) => copy(promptText(String(a.idea ?? ""), s.draft), "Prompt copied. Paste it into a chatbot.")],
  check: ["Check the chatbot's pasted reply", "reply:string", (a) => void (s.got = parseReply(String(a.reply ?? "")))],
  clear: ["Forget the last check (the reply was edited)", "", () => void (s.got = undefined)],
  fix: ["Copy a fix request to paste back to the chatbot", "", () => s.got && copy(fixRequest(s.got), "Fix request copied. Paste it back to the chatbot.")],
});
export const create = system("create", app, () => ({ text: s.text }));
