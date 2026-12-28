import * as Clipboard from "expo-clipboard";
import { toast } from "@utopia/core/ui";
import { changes } from "@utopia/runtime/about";
import { DEVICE, generate, Cancelled, NeedsKey, onDevice, Talk } from "@utopia/ai/ai";
import { markStep, noSetupPath, type NoSetupPath } from "@utopia/ai/deviceModel";
import type { Spec } from "@utopia/ai/specedit";

import { WHY, numbered, review } from "@utopia/ai/aiedit";
import { PRESET_BASE, catalog } from "@utopia/runtime/bundled";
import { toolApps } from "@utopia/runtime/toolhost";
import { catalogDenied } from "@utopia/runtime/toolload";
import { library, type Listing } from "@utopia/device/device";
import { byFamily } from "@utopia/device/families";
import type { UtopiaPackage } from "@utopia/runtime/package";
import { fixRequest, parseReply, promptText, type Parsed } from "../create/reply";
import { ops, provide, system } from "../capabilities";
import { take } from "../incoming";
import { nm, w } from "../strings/localize";
import { tell } from "@utopia/util/changes";
import { one, tile, lazyApp } from "./kit";
import { ls } from "@utopia/util/store";
import { getAndOpen, have } from "./nav";
const app = lazyApp("create");

type S = { /** which conversation this is: a late answer to an earlier one is dropped */ n: number; key?: boolean; draft?: UtopiaPackage; was?: UtopiaPackage; said: string[]; status: string; error: string; talk: Talk | null; diff: string[]; chat: boolean; blank: boolean; family: string; got?: Parsed; text: string; /** the spec the draft was built from (follow-ups edit it) */ spec?: Spec; /** a spec waiting for the person's OK before anything is built */ pend?: { spec: Spec; asked: string; done: (s: Spec | null) => void } };
let count = 0;
const fresh = (p: Record<string, string> = {}): S => { // `?base=id` remixes an installed app, `?d=` starts from an idea, `?fix=` from problems to fix
  const was = p.base ? library.get(p.base) ?? undefined : undefined;
  return { n: ++count, draft: was, was, said: [], status: "", error: "", talk: null, diff: [], chat: false, blank: !!(p.d || p.base || p.fix), family: "", text: p.d ?? (p.fix ? `Fix these problems, changing as little as possible:\n${p.fix}` : "") };
};
let nsp: NoSetupPath = { path: "none", downloadMB: 0, limits: [] }; // what this device can do with no key (K24)
const detect = async () => { const gpu = !!(globalThis as { navigator?: { gpu?: unknown } }).navigator?.gpu; nsp = noSetupPath({ webgpu: gpu, native: !!(await onDevice().catch(() => "")) && !gpu }); };
const TYPED = "utopia:createText";
let s = fresh(), all: Listing[] = [], off = new Set<string>(); // the screen's state; the catalog's apps for templates, and those the publisher switched off
/** The templates: the catalog read on open, plus tool apps whose chunk registered since (else what is listed depends on which loaded first). */
const known = (): Listing[] => [...all, ...(toolApps() as unknown as Listing[]).filter((t) => !off.has(t.utopia.id) && !all.some((p) => p.utopia.id === t.utopia.id))];
const ideas = () => [w("A habit tracker with streaks and a heatmap"), w("Split trip costs with friends"), w("A recipe box with photos and a shopping list"), w("Plant watering reminders"), w("A reading log with a yearly goal ring")];
const text = (t: string) => ({ text: t });
const copy = (t: string | Promise<string>, said: string) => Promise.resolve(t).then((v) => Clipboard.setStringAsync(v)).then(() => toast(said));
/** Loaded when a spec reaches the confirm screen (generate has already fetched it), so the entry does not carry the family catalog. */
let SE: typeof import("@utopia/ai/specedit") | undefined;
const BASES: Record<string, string> = PRESET_BASE ?? {}; // the web build has no presets bundled (bundled.web.ts): undefined there, as ways.ts knows
const rank = (p: Listing) => (BASES[p.utopia.id] || Object.values(BASES).includes(p.utopia.id) ? 0 : 1); // apps that have other ways come first
const install = (made: UtopiaPackage, pasted: boolean) => {
  const pkg = made.utopia.id === s.was?.utopia.id ? { ...made, utopia: { ...made.utopia, ...numbered(made, pasted) } } : made;
  if (!pasted) s.draft = pkg; // the next change counts on from it
  if (library.aiUrl() === DEVICE) markStep("installed");
  if (s.was) library.keep(s.was.utopia.id, WHY); // the working version is kept before anything replaces it, even when its rev didn't move
  take({ pkg, why: s.was ? WHY : undefined }, "replace", "push"); // an id you already have asks first; Cancel comes back to the draft
};
const failed = (e: unknown) => {
  if (e instanceof Talk) s.talk = e;
  else if (!(e instanceof Cancelled)) { s.error = (e as Error).message; s.key = e instanceof NeedsKey; }
};
const send = async (msg: string) => {
  const ai = library.ai(), m = msg.trim();
  if (!ai || !m || s.status || s.pend) return m; // not taken: the words go back to the box
  const n = s.n, here = () => s.n === n;
  const asked = s.talk ? `${s.said.join("\n")}\n${[s.talk.say, ...s.talk.ask].join(" ")}\nAnswer: ${m}` : m; // an answer carries the question it answers
  s = { ...s, blank: true, error: "", key: false, talk: null, said: [...s.said, m] };
  try { let spec = s.spec;
    const next = await generate(ai, asked, s.draft, (status) => { if (here()) { s.status = status; tell(); } }, { intent: true, spec: s.draft ? s.spec : undefined, probe: (await import("@utopia/ai/selfcheck")).probeNotes, onSpec: (sp) => (spec = sp), confirm: async (sp: Spec) => { SE = await import("@utopia/ai/specedit"); return !here() ? null : new Promise<Spec | null>((done) => { s.status = ""; s.pend = { spec: sp, asked, done }; tell(); }); } }); // confirm: the build waits for the confirm screen's buttons
    if (library.aiUrl() === DEVICE) markStep("draft");
    if (here()) s = { ...s, diff: s.draft ? changes(s.draft, next) : [], draft: next, spec: next === s.draft ? s.spec : spec };
  } catch (e) {
    if (here()) failed(e);
  } finally {
    if (here()) { s.status = ""; s.pend = undefined; }
  }
  return "";
};

type Groups = ReturnType<typeof byFamily<Listing>>;
const list = (items: string[]) => items.map((t) => text(`• ${t}`));
const template = (p: Listing) => ({ id: p.utopia.id, name: nm(p), sub: p.description ? w(p.description) : "", have: library.get(p.utopia.id) ? w("Open") : w("Get"), ...tile(p as never) });
/** The families to pick from, or the one picked with its apps. */
const templatesView = (groups: Groups, group?: Groups[number]) => ({
  pickNote: one(!group, {}),
  families: group ? [] : groups.map(({ family: f }) => ({ id: f.id, icon: f.icon, label: w(f.label) })),
  group: one(group, { label: group ? w(group.family.label) : "", apps: [...(group?.apps ?? [])].sort((a, b) => rank(a) - rank(b)).slice(0, 40).map(template) }),
});
/** The paste-from-any-chatbot composer, with what was wrong with the last reply. With no key it is the empty state's composer, under the Add a key button. */
const botView = (ai: unknown) => {
  const { draft, got } = s, pkg = got?.pkg, errors = got?.errors ?? [], warnings = pkg ? got.warnings : [];
  return {
    title: draft ? w("What should change in {name}?", { name: draft.name }) : w("What should it do?"), placeholder: draft ? w("“add a weekly chart”, “make it green”…") : w("Describe the app"),
    message: got?.message ? [text(got.message)] : [],
    errors: errors.length ? [{ head: w(errors.length === 1 ? "The app can't be installed yet. One problem:" : "The app can't be installed yet. {n} problems:", { n: errors.length }), lines: list(errors) }] : [],
    warnings: warnings.length ? [{ head: w("It works, but worth a look:"), lines: list(warnings) }] : [],
    fix: one(errors.length || warnings.length, {}),
    preview: one(pkg, { app: JSON.stringify(pkg), label: w("Install {name}", { name: pkg?.name }) }),
    back: one(ai, {}), addKey: one(!ai, {}),
  };
};
/** The AI's question back, when it answers with one instead of an app. */
const questionView = (talk: Talk | null) => one(talk, { say: talk?.say, ask: list(talk?.ask ?? []), options: (talk?.options ?? []).map((o) => ({ name: o.name, label: `${o.name}: ${o.tradeoff}` })), notAFit: one(talk?.notAFit, text(w("A plain list or a reminder may be enough."))) });
/** The draft: what changed, what it now asks for, its preview and the install button. */
const draftView = () => {
  const { draft, was } = s, look = draft ? review(draft, was) : undefined;
  return {
    diff: s.diff.map(text), asks: one(look?.asks.length, text(w("It now asks for: {list}", { list: look?.asks.join(", ") }))), problem: one(look?.problems.length, text(look?.problems[0] ?? "")),
    before: one(was && draft, { app: JSON.stringify(was) }), preview: one(draft, { app: JSON.stringify(draft), with: was ? w("With your change") : "" }),
    install: one(draft && !s.status && !look?.problems.length, { label: was ? w("Approve these changes to {name}", { name: draft?.name }) : w("Install {name}", { name: draft?.name }) }),
  };
};
/** The conversation with your own AI. */
const talkView = (ai: { name?: string } | null) => ({
  start: one(!s.said.length, { title: s.draft ? w("What should change in {name}?", { name: s.draft.name }) : w("What should it do?"), note: w("Describe it, then keep talking to change it. Using {name}.", { name: ai?.name }), ideas: s.draft ? [] : ideas().map(text) }),
  said: s.said.map(text), status: one(s.status, text(s.status)), error: one(s.error, text(s.error)), errorKey: one(s.key, {}),
  talk: questionView(s.talk),
  ...draftView(),
  bot: one(!s.status, {}), late: one(s.said.length, {}),
});

/** `/create?d=…&base=…&fix=…`: make an app by talking (every message builds or refines the draft, shown live; install when it's right), from a template, or with any chatbot when there is no key. */
provide("create", "Make an app: the templates, the conversation with the draft and its live preview, or the paste-from-any-chatbot path", () => {
  const ai = library.aiUrl() === DEVICE ? null : library.ai(), groups = byFamily(known()), group = groups.find((g) => g.family.id === s.family);
  return {
    templates: one(!s.blank, templatesView(groups, group)),
    gate: one(!s.blank && !group && !s.chat && !ai, {}),
    bot: one(s.blank && (s.chat || !ai), botView(ai)),
    confirm: one(s.pend && s.blank, s.pend && SE ? SE.confirmView(s.pend.spec, s.pend.asked, w) : {}),
    talk: one((s.blank || !group) && !s.chat && ai, talkView(ai)),
  };
}, { reset: (p) => void (s = fresh(p)), warm: () => (markStep("gate"), Promise.all([catalog().then((x) => void (all = x)), catalogDenied().then((x) => void (off = x)), detect()]).then(() => undefined)) });
ops("create", {
  keep: ["Keep the description typed so far, so setting up the AI (or a reload) does not lose it", "text:string", (a) => (a.text ? ls().setItem(TYPED, String(a.text)) : ls().removeItem(TYPED))],
  blank: ["Start from nothing instead of a template", "", () => void (s.blank = true)],
  family: ["Show one family of templates (empty: all families)", "id:string", (a) => void (s.family = String(a.id ?? ""))],
  get: ["Open a template's app, getting it first if you don't have it", "id:string", async (a) => {
    const p = known().find((x) => x.utopia.id === a.id);
    if (!p) return;
    await getAndOpen(p);
  }],
  change: ["Change a template's app with AI: start the conversation from it", "id:string", async (a) => {
    const p = known().find((x) => x.utopia.id === a.id);
    if (!p) return;
    await have(p);
    s = { ...fresh({ base: p.utopia.id }) };
  }],
  device: ["Use this device's own AI (no key, no server); undo by adding a key in Settings", "", async () => { await detect(); if (nsp.path === "none") return toast(w("This device has no built-in AI. Add a key or use any chatbot.")); markStep("chosen"); library.setAiUrl(DEVICE); }],
  chatbot: ["Use any chatbot (no key), or go back to your key", "on:boolean", (a) => void (s.chat = !!a.on, s.blank ||= !!a.on)],
  confirmEdit: ["On the confirm screen: change the spec (remove a field, add a suggested one, rename, other family)", "kind:string arg:string", (a) => void (s.pend && (s.pend = { ...s.pend, spec: SE!.editSpec(s.pend.spec, String(a.kind ?? ""), String(a.arg ?? "")) }))],
  confirmDone: ["On the confirm screen: build from the spec (ok) or drop it, leaving the box as if unsent", "ok:boolean", (a) => { const p = s.pend; s.pend = undefined; if (!a.ok) s.said = s.said.slice(0, -1); p?.done(a.ok ? p.spec : null); }],
  send: ["Say what the app should do, or answer a question; the draft builds or changes", "text:string", (a) => (ls().removeItem(TYPED), send(String(a.text ?? ""))), "string"],
  install: ["Install the draft (or the pasted chatbot's app); an id you already have asks first", "", () => { const pasted = s.chat || !library.ai(), pkg = pasted ? s.got?.pkg : s.draft; if (pkg) install(pkg, pasted); }],
  prompt: ["Copy the prompt to paste into any chatbot", "idea:string", (a) => copy(promptText(String(a.idea ?? ""), s.draft), "Prompt copied. Paste it into a chatbot.")],
  check: ["Check the chatbot's pasted reply", "reply:string", (a) => void (s.got = parseReply(String(a.reply ?? "")))],
  clear: ["Forget the last check (the reply was edited)", "", () => void (s.got = undefined)],
  fix: ["Copy a fix request to paste back to the chatbot", "", () => s.got && copy(fixRequest(s.got), "Fix request copied. Paste it back to the chatbot.")],
});
export const create = system("create", app, () => ({ text: s.text || (ls().getItem(TYPED) ?? "") }));
