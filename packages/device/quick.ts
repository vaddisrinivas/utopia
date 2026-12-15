// Quick actions (docs/guide/voice.md, "Widgets, notifications and shortcuts"): commands and app actions the person picked, each with its
// values fixed, so a tap runs it outside Utopia's screens — the Actions widget (src/shell/widget.*.tsx), Android launcher shortcuts and
// Routines (modules/utopia-voice pushes them), and links. Each is a voice request (voice.ts), run as a tap on this device: a destructive
// one still opens the confirm screen. Kept per device (`utopia:quick`), like reminders; never synced.
import { link } from "../../src/brand";
import type { Command } from "../../src/shell/commands";
import { contributors, shortcutsOf } from "../runtime/contributes";
import { library } from "./device";
import { names, SHELL, voice, type VoiceAsk, type VoiceDone } from "./voice";

export type Quick = { key: string; label: string; ask: VoiceAsk; phrase?: string };
const KEY = "utopia:quick", TRUST = "utopia:quickKey", RAN = "utopia:quickRan";
const ls = () => globalThis.localStorage;
const hear = new Set<() => void>();

/** Commands no fixed button can do, with why. Every other command can be a quick action (widget, notification, launcher shortcut). */
export const NOT_QUICK: Record<string, string> = {
  find_apps: "an answer to read (a list of apps), not a button",
  list_mcp_servers: "an answer to read, not a button",
  share_app: "gives a link to paste somewhere: the Share sheet does that",
  join_shared: "a share link is different each time",
  add_mcp_server: "an address typed once, in Settings → Connections",
};
export const quickable = (c: Command) => !NOT_QUICK[c.id];

export const quick = (): Quick[] => {
  try { const l = JSON.parse(ls().getItem(KEY) ?? "[]"); return Array.isArray(l) ? l : []; } catch { return []; }
};
/** The person's quick actions, then the shortcuts installed, allowed apps add (`utopia.contributes.shortcuts`; they leave with the app). */
export const withApps = (): Quick[] => [...quick(), ...shortcutsOf(contributors(library.all(), library.granted))];
const save = (l: Quick[]) => (ls().setItem(KEY, JSON.stringify(l)), hear.forEach((f) => f()));
export const onQuick = (f: () => void) => (hear.add(f), () => void hear.delete(f));

/** Adds one; `label` defaults to the action's name (and the app's, when it isn't Utopia's own). */
export function addQuick(ask: VoiceAsk, label?: string): Quick {
  const n = names(ask), q: Quick = { key: Math.random().toString(36).slice(2, 10), label: label?.trim() || (ask.app === SHELL ? n.action : `${n.action} · ${n.app}`), ask };
  save([...quick(), q]);
  return q;
}
export const removeQuick = (key: string) => save(quick().filter((q) => q.key !== key));
/** One by its key or its label as said. */
export const quickOf = (said: string) => withApps().find((q) => [q.key, q.label, q.phrase].some((x) => x?.toLowerCase() === said.trim().toLowerCase()));

/**
 * This device's key: a link carrying it runs like a tap (Android shortcuts and Routines, a widget's fallback), any other link opens the
 * confirm screen. It never leaves the device except inside the links the person copies or pins.
 */
export function trustKey() {
  let k = ls().getItem(TRUST);
  if (!k) ls().setItem(TRUST, (k = Array.from({ length: 4 }, () => Math.random().toString(36).slice(2, 10)).join("")));
  return k;
}
/** The quick action as a `<scheme>://voice/<do>?…&key=…` link. */
export const linkOf = (q: Quick) => {
  const { do: d, app, action, text, args } = q.ask;
  return link(`voice/${d}?${new URLSearchParams({ ...args, ...(app && { app }), ...(action && { action }), ...(text && { text }), key: trustKey() })}`);
};

/** Runs one as a tap here. `open` (a screen, or the confirm screen for a destructive one) is for the caller to show. */
export const runQuick = (q: Quick): Promise<VoiceDone> => voice(q.ask, true).catch((e: Error) => ({ ok: false, text: e.message }));

/** Widget buttons tapped while Utopia slept: each `{k, at}` once, oldest first (`at` past the last one run). */
export async function runTapped(tapped: { k: string; at: number }[] = [], done: (d: VoiceDone, q: Quick) => void) {
  const last = Number(ls().getItem(RAN)) || 0, todo = tapped.filter((t) => t.at > last).sort((a, b) => a.at - b.at);
  if (!todo.length) return;
  ls().setItem(RAN, String(todo[todo.length - 1].at));
  for (const t of todo) { const q = withApps().find((x) => x.key === t.k); if (q) done(await runQuick(q), q); }
}

/** A command said as "<id> <first value>" or "<app>/<action>": the request a quick action keeps. */
export function askOf(action: string, text?: string, args?: Record<string, string>): VoiceAsk {
  const [app, act] = action.includes("/") ? action.split("/", 2) : [SHELL, action];
  return { do: "run", app, action: act, ...(text && { text }), ...(args && { args }) };
}
