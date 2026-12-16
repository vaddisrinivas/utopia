// Voice (docs/guide/voice.md): Siri, Shortcuts and Spotlight (App Intents), Google Assistant (shortcuts) and Gemini (AppFunctions) reach
// every app through four generic native intents (open an app, run an action, add to a list, ask the assistant) that take the app and the
// action as parameters. This is their JS side: the index they read (the apps and their actions, from runlink.ts' callable list) and the
// answer to each request. No app has native code of its own. Native side: plugins/voice.js and modules/utopia-voice; the shell wires it (src/shell/voice.ts).
// Utopia itself is one more entry, id `shell`: its actions are the shell commands (src/shell/commands.ts: sync, backup, clear data, settings…).
// A destructive one, or an app action that clears or deletes, always opens the confirm screen naming the app and the action.
import type { Json } from "../../src/a2ui/types";
import { BRAND } from "../../src/brand";
import { COMMANDS, command, type Command } from "../../src/shell/commands";
import { isShut } from "./applock";
import { library } from "./device";
import { allowed, told, type Ran } from "../../packages/runner/headless";
import { lockedApp } from "./lock";
import { acceptsOf, initialData, shapeOf, type UtopiaPackage } from "../runtime/package";
import { risky, validate } from "../runtime/registry";
import { callable } from "../runtime/runlink";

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

/** Utopia's own entry in the index: the shell commands, each with its params as args (said text fills the first). */
export const SHELL = "shell";
const shellApp = (): VoiceApp => ({ id: SHELL, name: BRAND.name, actions: COMMANDS.map((c) => ({ id: c.id, name: c.title, args: Object.keys(c.params ?? {}) })) });

export const voiceIndex = (pkgs: UtopiaPackage[] = library.all()): VoiceIndex => ({
  v: 1,
  apps: [...reachable(pkgs).map((p) => {
    const list = listOf(p)?.key;
    return { id: p.utopia.id, name: p.name, ...(p.utopia.icon && { icon: p.utopia.icon }), ...(list && { list }), actions: callable([p]).map((c) => ({ id: c.action, name: c.name, args: c.args })) };
  }), ...(lockedApp() ? [] : [shellApp()])], // locked to one app: Utopia's own commands stay out too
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

/** A shell command by its id or title as said ("sync now" → sync_now). */
const findCommand = (said: string) => pick(COMMANDS, said, (c) => [c.id, c.title]);
const isShell = (said = "") => !lockedApp() && [SHELL, norm(BRAND.name)].includes(norm(said));
/** The app and the action a request names, in words, for the confirm screen. */
export function names(r: VoiceAsk): { app: string; action: string; destructive: boolean } {
  if (isShell(r.app)) { const c = findCommand(r.action ?? ""); return { app: BRAND.name, action: c?.title ?? r.action ?? "", destructive: !!c?.destructive }; }
  const pkg = findApp(r.app ?? ""), act = pkg && findAction(pkg, r.action ?? "");
  return { app: pkg?.name ?? r.app ?? "", action: act?.name ?? r.action ?? "", destructive: !!act && risky(act.action) };
}

/**
 * A request from a native intent: `app` and `action` as said or as ids, `text` what the person said to add, run with or ask; `args` more named values (a link's query). A watch or a
 * car (packages/device/glance.ts) also checks off an `item` (its glance key) and sends what was said as is (`say`): "add milk to groceries" adds, the rest is asked.
 */
export type VoiceAsk = { do: "open" | "run" | "add" | "ask" | "check" | "say"; app?: string; action?: string; text?: string; item?: string; args?: Record<string, string> };
/** `text` is said back; `open` is a path in Utopia to show (the native side opens `<scheme>://<open>`) when it can't be done here. */
export type VoiceDone = Ran & { open?: string };
const q = (o: Record<string, string>) => new URLSearchParams(o).toString();

/**
 * Answers one request. `here` is true when it came through the native intents (Siri, Shortcuts, Gemini on this device), which run it
 * without asking, like a tap (`via` names the caller for consent and the log: "voice", or "watch"); a `utopia://voice/<do>` link (Assistant, a fallback) could come from anywhere, so a change opens the confirm screen.
 */
export async function voice(r: VoiceAsk, here = false, ai?: (text: string) => Promise<string | null>, sure = false, via = "voice"): Promise<VoiceDone> {
  const text = (r.text ?? "").trim();
  if (r.do === "say") {
    const m = /^(?:add|put)\s+(.+?)\s+(?:to|on|in)\s+(?:my\s+|the\s+)?(.+?)(?:\s+list)?$/i.exec(text);
    return voice(m && findApp(m[2]) ? { do: "add", app: m[2], text: m[1] } : { do: "ask", text }, here, ai, false, via);
  }
  if (r.do === "ask") {
    if (!text) return { ok: true, text: "Opening the assistant", open: "chat" };
    const said = here && ai ? await ai(text).catch(() => null) : null;
    return said ? { ok: true, text: said } : { ok: true, text: "Opening the assistant", open: `chat?${q({ q: text })}` };
  }
  if (isShell(r.app)) return shell(r, text, here, sure);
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
  if (r.do === "check") {
    const [key, item] = (r.item ?? "").split("/"), data = { ...(library.data(id) ?? initialData(pkg)) }, rows = data[key];
    const at = Array.isArray(rows) ? rows.findIndex((x) => !!x && typeof x === "object" && String((x as { id?: unknown }).id) === item) : -1;
    if (at < 0) return { ok: false, text: `That's gone from ${pkg.name}.` };
    if (!here) return { ok: false, text: `Check it off in ${pkg.name}.`, open: `app/${id}` };
    const row = (rows as Record<string, Json>[])[at];
    library.save(id, { ...data, [key]: (rows as Json[]).map((x, i) => (i === at ? { ...row, done: true } : x)) });
    told(id);
    return { ok: true, text: `Done: ${Object.values(row).find((v) => typeof v === "string" && v !== row.id && !/^\d{4}-/.test(v)) ?? "checked off"}` };
  }
  const act = r.action ? findAction(pkg, r.action) : undefined;
  if (!act) return { ok: false, text: r.action ? `${pkg.name} has no action ${r.action} to run.` : `Say what to run in ${pkg.name}.` };
  if (!here || (risky(act.action) && !sure)) return { ...confirm, open: `voice/run?${q({ app: id, action: act.action, ...(text && { text }) })}` };
  const event = validate(id, act.action, text && act.args[0] ? { [act.args[0]]: text } : {}) ?? {}; // what was said fills its first value
  return (await import("../runtime/capabilities")).run({ cap: `${id}.${act.action}`, args: event, caller: { kind: via === "watch" || via === "tv" ? "device" : "link", id: via }, approved: true, declared: true }); // asked above when it takes something away
}

/** A shell command asked by voice or a link: said text fills its first param. A link, or a destructive command, waits for the confirm screen. */
async function shell(r: VoiceAsk, text: string, here: boolean, sure: boolean): Promise<VoiceDone> {
  if (r.do === "open") return { ok: true, text: `Opening ${BRAND.name}`, open: "" };
  if (r.do !== "run") return { ok: false, text: `Say which of ${BRAND.name}'s actions to run.` };
  const c: Command | undefined = findCommand(r.action ?? "");
  if (!c) return { ok: false, text: r.action ? `${BRAND.name} has no action ${r.action}.` : `Say what to run in ${BRAND.name}.` };
  if (!here || (c.destructive && !sure)) return { ok: true, text: `Confirm in ${BRAND.name}`, open: `voice/run?${q({ ...r.args, app: SHELL, action: c.id, ...(text && { text }) })}` };
  const first = Object.keys(c.params ?? {})[0];
  const args = Object.fromEntries(Object.entries(r.args ?? {}).map(([k, v]) => [k.replace(/^arg\./, ""), v])); // arg.app: a value named like the request's own keys
  return command(c.id, { ...args, ...(first && text && { [first]: text }) });
}
