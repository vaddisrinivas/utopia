import * as Clipboard from "expo-clipboard";
import { router } from "expo-router";
import { toast } from "../../renderer/ui";
import { changes } from "../../utopia/about";
import { generate, Talk } from "../../utopia/ai";
import { WHY, review } from "../../utopia/aiedit";
import { PRESET_BASE, catalog } from "../../utopia/bundled";
import { library, type Listing } from "../../utopia/device";
import { byFamily } from "../../utopia/families";
import type { UtopiaPackage } from "../../utopia/package";
import app from "../../../apps/system/create.utopia.json";
import { fixRequest, parseReply, promptText, type Parsed } from "../create/reply";
import { ops, provide, system } from "../capabilities";
import { take } from "../incoming";
import { nm, w } from "../strings/localize";
import { tell } from "../undo";
import { tile } from "./kit";

type S = { draft?: UtopiaPackage; was?: UtopiaPackage; said: string[]; status: string; error: string; talk: Talk | null; diff: string[]; chat: boolean; blank: boolean; family: string; got?: Parsed; text: string };
const fresh = (p: Record<string, string> = {}): S => { // `?base=id` remixes an installed app, `?d=` starts from an idea, `?fix=` from problems to fix
  const was = p.base ? library.get(p.base) ?? undefined : undefined;
  return { draft: was, was, said: [], status: "", error: "", talk: null, diff: [], chat: false, blank: !!(p.d || p.base || p.fix), family: "", text: p.d ?? (p.fix ? `Fix these problems, changing as little as possible:\n${p.fix}` : "") };
};
let s = fresh(), all: Listing[] = []; // the screen's state; the catalog's apps for templates
const ideas = () => [w("A habit tracker with streaks and a heatmap"), w("Split trip costs with friends"), w("A recipe box with photos and a shopping list"), w("Plant watering reminders"), w("A reading log with a yearly goal ring")];
const one = <T>(on: unknown, x: T) => (on ? [x] : []);
const text = (t: string) => ({ text: t });
const copy = (t: string, said: string) => Clipboard.setStringAsync(t).then(() => toast(said));
const rank = (p: Listing) => (PRESET_BASE[p.utopia.id] || Object.values(PRESET_BASE).includes(p.utopia.id) ? 0 : 1); // apps that have other ways come first
const install = (pkg: UtopiaPackage) => {
  if (s.was) library.keep(s.was.utopia.id, WHY); // the working version is kept before anything replaces it, even when its rev didn't move
  take({ pkg, why: s.was ? WHY : undefined }, "replace", "push"); // an id you already have asks first; Cancel comes back to the draft
};
const send = async (msg: string) => {
  const ai = library.ai(), m = msg.trim();
  if (!ai || !m || s.status) return;
  const asked = s.talk ? `${s.said.join("\n")}\n${[s.talk.say, ...s.talk.ask].join(" ")}\nAnswer: ${m}` : m; // an answer carries the question it answers
  s = { ...s, error: "", talk: null, said: [...s.said, m] };
  try {
    const next = await generate(ai, asked, s.draft, (status) => (s.status = status, tell()));
    s = { ...s, diff: s.draft ? changes(s.draft, next) : [], draft: next };
  } catch (e) {
    if (e instanceof Talk) s.talk = e;
    else s.error = (e as Error).message;
  } finally {
    s.status = "";
  }
};

/** `/create?d=…&base=…&fix=…`: make an app by talking (every message builds or refines the draft, shown live; install when it's right), from a template, or with any chatbot when there is no key. */
provide("create", "Make an app: the templates, the conversation with the draft and its live preview, or the paste-from-any-chatbot path", () => {
  const ai = library.ai(), { draft, was, got } = s, look = draft ? review(draft, was) : undefined, groups = byFamily(all), group = groups.find((g) => g.family.id === s.family), pkg = got?.pkg;
  const list = (items: string[]) => items.map((t) => text(`• ${t}`));
  return {
    templates: one(!s.blank, {
      pickNote: one(!group, {}),
      families: group ? [] : groups.map(({ family: f, apps }) => ({ id: f.id, icon: f.icon, label: `${w(f.label)} · ${apps.length}` })),
      group: one(group, { label: group ? w(group.family.label) : "", apps: [...(group?.apps ?? [])].sort((a, b) => rank(a) - rank(b)).slice(0, 40).map((p) => ({ id: p.utopia.id, name: nm(p), sub: p.description ? w(p.description) : "", have: library.get(p.utopia.id) ? w("Open") : w("Get"), ...tile(p as never) })) }),
    }),
    gate: one(s.blank && !s.chat && !ai, {}),
    bot: one(s.blank && s.chat, {
      title: draft ? w("What should change in {name}?", { name: draft.name }) : w("What should it do?"), placeholder: draft ? w("“add a weekly chart”, “make it green”…") : w("Describe the app"),
      message: got?.message ? [text(got.message)] : [],
      errors: got?.errors.length ? [{ head: w(got.errors.length === 1 ? "The app can't be installed yet. One problem:" : "The app can't be installed yet. {n} problems:", { n: got.errors.length }), lines: list(got.errors) }] : [],
      warnings: pkg && got.warnings.length ? [{ head: w("It works, but worth a look:"), lines: list(got.warnings) }] : [],
      fix: one(got?.errors.length || (pkg && got.warnings.length), {}),
      preview: one(pkg, { app: JSON.stringify(pkg), label: w("Install {name}", { name: pkg?.name }) }),
      back: one(ai, {}), addKey: one(!ai, {}),
    }),
    talk: one(s.blank && !s.chat && ai, {
      start: one(!s.said.length, { title: draft ? w("What should change in {name}?", { name: draft.name }) : w("What should it do?"), note: w("Describe it, then keep talking to change it. Using {name}.", { name: ai?.name }) + (ai?.small ? " " + w("Simple apps only (a list, log, checklist or counter).") : ""), ideas: draft ? [] : ideas().map((t) => ({ text: t })) }),
      said: s.said.map(text), status: one(s.status, text(s.status)), error: one(s.error, text(s.error)),
      talk: one(s.talk, { say: s.talk?.say, ask: list(s.talk?.ask ?? []), options: (s.talk?.options ?? []).map((o) => ({ name: o.name, label: `${o.name}: ${o.tradeoff}` })), notAFit: one(s.talk?.notAFit, text(w("A plain list or a reminder may be enough."))) }),
      diff: (s.diff).map(text), asks: one(look?.asks.length, text(w("It now asks for: {list}", { list: look?.asks.join(", ") }))), problem: one(look?.problems.length, text(look?.problems[0] ?? "")),
      before: one(was && draft, { app: JSON.stringify(was) }), preview: one(draft, { app: JSON.stringify(draft), with: was ? w("With your change") : "" }),
      install: one(draft && !s.status && !look?.problems.length, { label: was ? w("Approve these changes to {name}", { name: draft?.name }) : w("Install {name}", { name: draft?.name }) }),
      bot: one(!s.status, {}),
    }),
  };
}, { reset: (p) => void (s = fresh(p)), warm: () => catalog().then((x) => void (all = x)) });
ops("create", {
  blank: ["Start from nothing instead of a template", "", () => void (s.blank = true)],
  family: ["Show one family of templates (empty: all families)", "id:string", (a) => void (s.family = String(a.id ?? ""))],
  get: ["Open a template's app, getting it first if you don't have it", "id:string", async (a) => {
    const p = all.find((x) => x.utopia.id === a.id);
    if (!p) return;
    try { if (!library.get(p.utopia.id)) library.install(await library.fetchApp(p)); router.push({ pathname: "/app/[id]", params: { id: p.utopia.id } }); } catch (e) { toast(w("Couldn't get {name}: {p2}", { name: nm(p), p2: String((e as Error).message).split("\n")[0] })); }
  }],
  change: ["Change a template's app with AI: start the conversation from it", "id:string", async (a) => {
    const p = all.find((x) => x.utopia.id === a.id);
    if (!p) return;
    if (!library.get(p.utopia.id)) library.install(await library.fetchApp(p));
    s = { ...fresh({ base: p.utopia.id }) };
  }],
  chatbot: ["Use any chatbot (no key), or go back to your key", "on:boolean", (a) => void (s.chat = !!a.on)],
  send: ["Say what the app should do, or answer a question; the draft builds or changes", "text:string", (a) => send(String(a.text ?? ""))],
  install: ["Install the draft (or the pasted chatbot's app); an id you already have asks first", "", () => { const pkg = s.chat ? s.got?.pkg : s.draft; if (pkg) install(pkg); }],
  prompt: ["Copy the prompt to paste into any chatbot", "idea:string", (a) => copy(promptText(String(a.idea ?? ""), s.draft), "Prompt copied. Paste it into a chatbot.")],
  check: ["Check the chatbot's pasted reply", "reply:string", (a) => void (s.got = parseReply(String(a.reply ?? "")))],
  clear: ["Forget the last check (the reply was edited)", "", () => void (s.got = undefined)],
  fix: ["Copy a fix request to paste back to the chatbot", "", () => s.got && copy(fixRequest(s.got), "Fix request copied. Paste it back to the chatbot.")],
});
export const create = system("create", app, () => ({ text: s.text }));
