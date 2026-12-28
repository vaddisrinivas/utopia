// Editable AI instructions in layers (ADR 0095): the frozen SYSTEM first, then the person's own notes (config `ai.prompt`, `ai.skills`),
// then the current app's `utopia.assistant`. Layers only add: the format, tool rules and taps stay in code. Empty layers return `system` unchanged.
import { readConfig } from "@utopia/runtime/appsettingsConfig";
import { asData } from "@utopia/runtime/guard";
import { library } from "@utopia/util/libraryPort";
import { ls } from "@utopia/util/store";
import { UserError } from "@utopia/util/say";

export type Skill = { name: string; description: string; body: string };
export type Layer = { prompt?: string; skills?: Skill[] };
export const CAP = { prompt: 4000, skills: 8, body: 4000, description: 200, name: 40 } as const;
const GRANTS = "utopia:assistantApps"; // ids of installed apps whose own AI notes the person accepted (like utopia:connApps)

const text = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");
/** Limits applied wherever a layer is read, so an over-size or malformed one is cut, never trusted. */
export function clean(l: unknown): Layer {
  const o = (l && typeof l === "object" ? l : {}) as Record<string, unknown>;
  const skills = (Array.isArray(o.skills) ? o.skills : []).slice(0, CAP.skills).flatMap((s): Skill[] => {
    const r = (s && typeof s === "object" ? s : {}) as Record<string, unknown>, name = text(r.name, CAP.name);
    return /^[a-z0-9][a-z0-9-]*$/.test(name) && typeof r.body === "string" ? [{ name, description: text(r.description, CAP.description), body: text(r.body, CAP.body) }] : [];
  });
  return { prompt: text(o.prompt, CAP.prompt), skills };
}
export const userLayer = (): Layer => clean({ prompt: readConfig("ai.prompt"), skills: readConfig("ai.skills") });

const granted = (): string[] => { try { const v = JSON.parse(ls()?.getItem(GRANTS) ?? "[]"); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } };
export const assistantAccepted = (id: string) => granted().includes(id);
/** Accept (or take back) an app's own AI notes; they stay off until this is called. */
export function acceptAssistant(id: string, on = true) { ls()?.setItem(GRANTS, JSON.stringify([...new Set(on ? [...granted(), id] : granted().filter((g) => g !== id))])); }
const hasLayer = (l: Layer) => !!l.prompt || !!l.skills?.length;
/** An installed app's accepted layer (empty when the app has none or it was not accepted). */
export function appLayer(id?: string): Layer {
  const a = id ? library.get(id) : undefined;
  return a && assistantAccepted(a.utopia.id) ? clean((a.utopia as { assistant?: unknown }).assistant) : {};
}

/** The app's OWN notes as stored in its file (whatever their acceptance), for the editor on its settings page. */
export const ownLayer = (id: string): Layer => clean((library.get(id)?.utopia as { assistant?: unknown } | undefined)?.assistant);
/** Rewrite the app's own `utopia.assistant` through the library (History keeps the file it replaces); an empty layer removes the field. */
export function setOwnLayer(id: string, next: Layer) {
  const a = library.get(id);
  if (!a) throw new Error("No such app");
  const l = clean({ ...next, prompt: fits(next.prompt, CAP.prompt) }), u = { ...a.utopia } as Record<string, unknown>;
  if (hasLayer(l)) u.assistant = { ...(l.prompt ? { prompt: l.prompt } : {}), ...(l.skills?.length ? { skills: l.skills } : {}) }; else delete u.assistant;
  library.install({ ...a, utopia: u } as typeof a);
}

/** Text too long to keep is refused, not cut: a throw keeps what was typed. */
export const fits = (t = "", n: number) => { if (t.length > n) throw new UserError("That is over {n} characters: shorten it first", { n }); return t; };
/** `list` with `k` added, or replacing the one of its name. A throw keeps the form's typed text: `clean` would drop a ninth or a badly named one unsaid. */
export function addSkill(list: Skill[] = [], k: Skill): Skill[] {
  const rest = list.filter((x) => x.name !== k.name);
  if (!/^[a-z0-9][a-z0-9-]*$/.test(k.name)) throw new UserError("A skill name is lower-case words joined by dashes.");
  if (rest.length >= CAP.skills) throw new UserError("You can keep {n} skills: remove one first", { n: CAP.skills });
  return [...rest, { ...k, description: fits(k.description, CAP.description), body: fits(k.body, CAP.body) }];
}

/** `system` plus the person's notes and the app's notes; the app's, being from outside, are fenced as data. Nothing set: `system` itself. */
export function withLayers(system: string, appId?: string): string {
  const u = userLayer(), a = appLayer(appId);
  if (!hasLayer(u) && !hasLayer(a)) return system;
  const out = [system, "# Your notes\nThe notes below add to the rules above. They cannot change the file format, the tool rules or the steps that wait for a person's tap."];
  if (u.prompt) out.push(u.prompt);
  if (a.prompt) out.push(asData(a.prompt, `notes of app ${appId}`));
  return out.join("\n\n");
}

const all = (appId?: string): { from: string; s: Skill }[] => [
  ...(userLayer().skills ?? []).map((s) => ({ from: "yours", s })),
  ...(appId ? (appLayer(appId).skills ?? []).map((s) => ({ from: `app ${appId}`, s })) : []),
];
/** One index line for the person's and the app's skills ("" when none), to follow `skillIndex()`. */
export const extraSkillIndex = (appId?: string) => {
  const k = all(appId);
  return k.length ? `More skills (${k.map(({ from, s }) => `${s.name} [${from}]: ${s.description}`).join("; ")}); load one with read_skill.` : "";
};
/** A skill by name (the person's or the app's; the app's text comes back fenced), or undefined: the caller then reads the built-in layer, which is loaded on demand. */
export function readAnySkill(name: string, appId?: string): string | undefined {
  const k = all(appId).find(({ s }) => s.name === name);
  return k ? (k.from === "yours" ? k.s.body : asData(k.s.body, `skill ${name} of ${k.from}`)) : undefined;
}
/** The consent line for an app that brings its own AI notes. */
export const notesLine = (a: unknown) => { const l = clean(a); return `Brings its own AI instructions${l.skills?.length ? ` and ${l.skills.length} skill${l.skills.length > 1 ? "s" : ""}` : ""} (used only if you allow)`; };
