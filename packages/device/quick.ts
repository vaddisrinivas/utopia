import { secretId, shortId } from "@utopia/util/id";
// Quick actions (docs/guide/voice.md, "Widgets, notifications and shortcuts"): commands and app actions the person picked, each with its
// values fixed, so a tap runs it outside Utopia's screens — the Actions widget (src/shell/widget.*.tsx), Android launcher shortcuts and
// Routines (modules/utopia-voice pushes them), and links. Each is a voice request (voice.ts), run as a tap on this device: a destructive
// one still opens the confirm screen. Kept per device (`utopia:quick`), like reminders; never synced.
import { link } from "@utopia/util/brand";
import { inWords } from "@utopia/util/say";
import type { Command } from "../../src/shell/commands";
import { contributors, shortcutsOf, type Quick } from "@utopia/runtime/contributes";
import { usable } from "@utopia/runtime/ran";
import { mayShow } from "@utopia/runtime/shut";
import { heldBy } from "@utopia/net/rules";
import { library } from "./device";
import { names, SHELL, voice, type VoiceAsk, type VoiceDone } from "./voice";
import { ls } from "@utopia/util/store";
import { canon } from "@utopia/util/json";

export type { Quick };
const KEY = "utopia:quick", TRUST = "utopia:quickKey", RAN = "utopia:quickRan";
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
const plainly = (ask: VoiceAsk) => { const n = names(ask); return [n.action, n.app].filter(Boolean).join(" · "); };
const all = (): Quick[] => [...quick(), ...shortcutsOf(contributors(library.all(), usable))];
/** As the system is told of them: one for an app that may not be shown there by the action's and the app's name, since the person's own label can name an entry. A device locked as lost tells of none. */
export const withApps = (): Quick[] => (heldBy() ? [] : all()).map((q) => (mayShow(q.ask.app ?? "", "kept") ? q : { ...q, label: plainly(q.ask) }));
const save = (l: Quick[]) => (ls().setItem(KEY, JSON.stringify(l)), hear.forEach((f) => f()));
export const onQuick = (f: () => void) => (hear.add(f), () => void hear.delete(f));

/** Adds one; `label` defaults to the action's name (and the app's, when it isn't Utopia's own). */
export function addQuick(ask: VoiceAsk, label?: string): Quick {
  const n = names(ask), q: Quick = { key: shortId(8), label: label?.trim() || (ask.app === SHELL ? n.action : `${n.action} · ${n.app}`), ask };
  save([...quick(), q]);
  return q;
}
/** Removes one. Returns an Undo: the same one, key and all, in its place. */
export function removeQuick(key: string) {
  const was = quick(), at = was.findIndex((q) => q.key === key);
  save(was.filter((q) => q.key !== key));
  return () => { if (at >= 0) save([...quick().slice(0, at), was[at]!, ...quick().slice(at)]); };
}
/** The one that does what a widget's button says: two widgets may both have a "+1", each for its own app. */
export const quickFor = (b: { label: string; app: string; action: string; args?: Record<string, string> }) => quick().find((q) => q.label === b.label && q.ask.app === b.app && q.ask.action === b.action && canon(q.ask.args ?? {}) === canon(b.args ?? {}));
/** One by its key or its label as said. */
export const quickOf = (said: string) => all().find((q) => [q.key, q.label, q.phrase].some((x) => x?.toLowerCase() === said.trim().toLowerCase()));

/**
 * This device's key: a link carrying it runs like a tap (Android shortcuts and Routines, a widget's fallback), any other link opens the
 * confirm screen. It never leaves the device except inside the links the person copies or pins.
 */
export function trustKey() {
  let k = ls().getItem(TRUST);
  if (!k) ls().setItem(TRUST, (k = secretId(16)));
  return k;
}
/** The quick action as a `<scheme>://voice/<do>?…&key=…` link. */
export const linkOf = (q: Quick) => {
  const { do: d, app, action, text, args } = q.ask;
  return link(`voice/${d}?${new URLSearchParams({ ...args, ...(app && { app }), ...(action && { action }), ...(text && { text }), key: trustKey() })}`);
};

/** Runs one as a tap here. `open` (a screen, or the confirm screen for a destructive one) is for the caller to show. */
export const runQuick = (q: Quick): Promise<VoiceDone> => voice(q.ask, true).catch((e) => ({ ok: false, text: inWords(e) }));

/** Widget buttons tapped while Utopia slept: each `{k, at}` once, oldest first (`at` past the last one run by that widget, `source`). */
export async function runTapped(tapped: { k: string; at: number }[] = [], done: (d: VoiceDone, q: Quick) => void, source?: string) {
  const mark = source ? `${RAN}:${source}` : RAN, last = Number(ls().getItem(mark) ?? ls().getItem(RAN)) || 0, todo = tapped.filter((t) => t.at > last).sort((a, b) => a.at - b.at);
  if (!todo.length) return;
  ls().setItem(mark, String(todo[todo.length - 1].at));
  for (const t of todo) { const q = withApps().find((x) => x.key === t.k); if (q) done(await runQuick(q), q); }
}

/** A command said as "<id> <first value>" or "<app>/<action>": the request a quick action keeps. */
export function askOf(action: string, text?: string, args?: Record<string, string>): VoiceAsk {
  const [app, act] = action.includes("/") ? action.split("/", 2) : [SHELL, action];
  return { do: "run", app, action: act, ...(text && { text }), ...(args && { args }) };
}
