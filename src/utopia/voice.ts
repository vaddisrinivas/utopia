// Voice (docs/guide/voice.md): Siri, Shortcuts and Spotlight (App Intents), Google Assistant (shortcuts) and Gemini (AppFunctions) reach
// every app through four generic native intents (open an app, run an action, add to a list, ask the assistant) that take the app and the
// action as parameters. This is their JS side: the index they read (the apps and their actions, from runlink.ts' callable list) and the
// answer to each request. No app has native code of its own. Native side: plugins/voice.js and modules/utopia-voice; the shell wires it (src/shell/voice.ts).
import type { Json } from "../a2ui/types";
import { isShut } from "./applock";
import { library } from "./device";
import { allowed, runHeadless, told, type Ran } from "./headless";
import { lockedApp } from "./lock";
import { acceptsOf, initialData, shapeOf, type UtopiaPackage } from "./package";
import { validate } from "./registry";
import { callable } from "./runlink";

/** One app as the native intents see it: `list` is where "Add … to <app>" goes, `actions` what "Run …" offers. */
export type VoiceApp = { id: string; name: string; icon?: string; list?: string; actions: { id: string; name: string; args: string[] }[] };
/** The file the native side reads (App Group on iOS, the app's files on Android), written when it changes. */
export type VoiceIndex = { v: 1; apps: VoiceApp[] };

/** Apps a voice can reach: not shut behind its lock, and only the one app while Utopia is locked to it. */
const reachable = (pkgs: UtopiaPackage[]) => pkgs.filter((p) => !isShut(p.utopia.id) && (!lockedApp() || lockedApp() === p.utopia.id));

/** The list "add" puts text in, and the field it fills: its `accepts` text role, else its first text field. */
export function listOf(p: UtopiaPackage): { key: string; field: string } | undefined {
  const data = initialData(p), keys = [...new Set([...Object.keys(p.utopia.lists ?? {}), ...Object.keys(data).filter((k) => Array.isArray(data[k]))])];
  for (const key of keys) {
    const shape = shapeOf(p, key) ?? {}, field = acceptsOf(p, key)?.text ?? Object.keys(shape).find((f) => shape[f] === "text" || shape[f] === "longtext");
    if (field) return { key, field };
  }
}

export const voiceIndex = (pkgs: UtopiaPackage[] = library.all()): VoiceIndex => ({
  v: 1,
  apps: reachable(pkgs).map((p) => {
    const list = listOf(p)?.key;
    return { id: p.utopia.id, name: p.name, ...(p.utopia.icon && { icon: p.utopia.icon }), ...(list && { list }), actions: callable([p]).map((c) => ({ id: c.action, name: c.name, args: c.args })) };
  }),
});

const norm = (s = "") => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** What was said, matched to one of `all` by its names: exactly, then by its start ("habits app" → Habits), then anywhere in it. */
function pick<T>(all: T[], said: string, names: (t: T) => string[]): T | undefined {
  const w = norm(said), ns = (t: T) => names(t).map(norm).filter(Boolean);
  if (!w) return undefined;
  return all.find((t) => ns(t).includes(w)) ?? all.find((t) => ns(t).some((n) => n.startsWith(w) || w.startsWith(`${n} `))) ?? all.find((t) => ns(t).some((n) => n.includes(w)));
}
/** An installed app by its id or its name as said. */
export const findApp = (said: string) => pick(reachable(library.all()), said, (p) => [p.utopia.id, p.name]);
/** One of the app's callable actions by its id or its name in words ("water up" → water_up). */
export const findAction = (p: UtopiaPackage, said: string) => pick(callable([p]), said, (c) => [c.action, c.name]);

/** A request from a native intent: `app` and `action` as said or as ids, `text` what the person said to add, run with or ask. */
export type VoiceAsk = { do: "open" | "run" | "add" | "ask"; app?: string; action?: string; text?: string };
/** `text` is said back; `open` is a path in Utopia to show (the native side opens `<scheme>://<open>`) when it can't be done here. */
export type VoiceDone = Ran & { open?: string };
const q = (o: Record<string, string>) => new URLSearchParams(o).toString();

/**
 * Answers one request. `here` is true when it came through the native intents (Siri, Shortcuts, Gemini on this device), which run it
 * without asking, like a tap; a `utopia://voice/<do>` link (Assistant, a fallback) could come from anywhere, so a change opens the confirm screen.
 */
export async function voice(r: VoiceAsk, here = false, ai?: (text: string) => Promise<string | null>): Promise<VoiceDone> {
  const text = (r.text ?? "").trim();
  if (r.do === "ask") {
    if (!text) return { ok: true, text: "Opening the assistant", open: "chat" };
    const said = here && ai ? await ai(text).catch(() => null) : null;
    return said ? { ok: true, text: said } : { ok: true, text: "Opening the assistant", open: `chat?${q({ q: text })}` };
  }
  const pkg = r.app ? findApp(r.app) : undefined;
  if (!pkg) return { ok: false, text: r.app ? `No app called ${r.app} here.` : "Say which app." };
  const id = pkg.utopia.id;
  if (r.do === "open") return { ok: true, text: `Opening ${pkg.name}`, open: `app/${id}` };
  if (!allowed(pkg)) return { ok: false, text: `${pkg.name} isn't allowed yet: open it once.`, open: `app/${id}` };
  const confirm = { ok: true, text: `Confirm in ${pkg.name}`, open: `voice/${r.do}?${q({ app: id, ...(r.action && { action: r.action }), ...(text && { text }) })}` };
  if (r.do === "add") {
    const l = listOf(pkg);
    if (!l) return { ok: false, text: `${pkg.name} has no list to add to.` };
    if (!text) return { ok: false, text: `Say what to add to ${pkg.name}.` };
    if (!here) return confirm;
    const data = { ...(library.data(id) ?? initialData(pkg)) }, items = Array.isArray(data[l.key]) ? data[l.key] as Json[] : [];
    library.save(id, { ...data, [l.key]: [...items, { id: Math.random().toString(36).slice(2, 10), at: Date.now(), [l.field]: text }] });
    told(id);
    return { ok: true, text: `Added ${text} to ${pkg.name}` };
  }
  const act = r.action ? findAction(pkg, r.action) : undefined;
  if (!act) return { ok: false, text: r.action ? `${pkg.name} has no action ${r.action} to run.` : `Say what to run in ${pkg.name}.` };
  if (!here) return { ...confirm, open: `voice/run?${q({ app: id, action: act.action, ...(text && { text }) })}` };
  const event = validate(id, act.action, text && act.args[0] ? { [act.args[0]]: text } : {}) ?? {}; // what was said fills its first value
  return runHeadless(id, act.action, event);
}
