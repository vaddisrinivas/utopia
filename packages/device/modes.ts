// Modes (docs/guide/modes.md): a named set of which apps and widgets home shows, which apps may notify, a theme, and commands
// (src/shell/commands.ts) run on enter and on exit. What switches one is a Workflows rule (flows.ts) whose step is the command `enter_mode`
// or `leave_mode`, so time, place, Wi-Fi, Bluetooth, charging and the OS's own focus are the engine's triggers (osModes.ts adds
// the new ones); an iPhone Focus maps straight to a mode (fromFocus). Mode definitions should travel to your other devices (follow-up, ADR 0108);
// which one is on stays per device.
import { newId } from "@utopia/util/id";
import { inWords } from "@utopia/util/say";
import { adopt, approve } from "@utopia/net/guard";
import { library } from "./device";
import { osState, startOsModes, tellModes, type OsState } from "./osModes";
import { ls } from "@utopia/util/store";
import { fixedLook, ruled } from "@utopia/net/manage";
import { heldBy, mayOpen } from "@utopia/net/rules";

type Step = { do: string; with?: Record<string, unknown> };
export type Mode = {
  id: string; name: string; icon?: string;
  /** The apps home shows (none: all). */
  apps?: string[];
  /** The apps whose widgets home shows (none: as without a mode). */
  widgets?: string[];
  /** Notifications from Utopia's apps are held back, except these apps'. */
  quiet?: boolean; allow?: string[];
  /** Plain: Home shows no widgets or cards, only your apps (the Simple preset). */
  plain?: boolean;
  theme?: "system" | "light" | "dark";
  /** How Utopia looks and speaks while it is on (put back on leaving): density, font, text size, language, as Settings spells them. */
  look?: Partial<Record<keyof typeof LOOKS, string>>;
  enter?: Step[]; exit?: Step[];
};
/** The mode on now, how it came on, and the theme it replaced (put back on leaving). */
type On = { id: string; by: string; at: number; theme?: string | null; was?: Record<string, string | null> };

const MODES = "utopia:modes", ON = "utopia:mode", THEME = "utopia:theme"; // THEME_KEY (renderer/theme.ts), not imported: this loads in tests and the background
/** The Settings keys a mode may change (theme.ts, strings/index.ts). */
const LOOKS = { density: "utopia:density", font: "utopia:font", textScale: "utopia:textScale", lang: "utopia:lang" } as const;
const read = <T,>(k: string, d: T): T => {
  try {
    return (JSON.parse(ls().getItem(k) ?? "null") as T) ?? d;
  } catch {
    return d;
  }
};
const DEFAULT_MODES: Mode[] = [
  { id: "work", name: "Work", icon: "💼" },
  { id: "sleep", name: "Sleep", icon: "🌙", quiet: true, theme: "dark" },
  { id: "drive", name: "Drive", icon: "🚗", quiet: true },
  { id: "gym", name: "Gym", icon: "🏋️" },
];
const heard = new Set<() => void>();
/** Calls `f` when the modes or the one on change; returns what stops it. */
export const onMode = (f: () => void) => (heard.add(f), () => void heard.delete(f));
const tell = () => heard.forEach((f) => f());

export const modes = (): Mode[] => {
  const m = read<unknown>(MODES, null);
  return Array.isArray(m) ? (m as Mode[]).filter((x) => x && typeof x === "object" && typeof x.id === "string") : DEFAULT_MODES;
};
/** Adds or replaces a mode (by id; a new one gets an id), or removes it with `null`. */
export function saveMode(m: Partial<Mode> & { name: string } | null, remove?: string): Mode | undefined {
  const all = modes();
  if (!m) return (ls().setItem(MODES, JSON.stringify(all.filter((x) => x.id !== remove))), library.syncSoon(), tell(), undefined);
  const made: Mode = { ...m, id: m.id || newId(), name: m.name.trim() || "Mode" };
  ls().setItem(MODES, JSON.stringify(all.some((x) => x.id === made.id) ? all.map((x) => (x.id === made.id ? made : x)) : [...all, made]));
  library.syncSoon();
  tell();
  return made;
}
/** The mode with exactly this id or name: what is changed or deleted. */
export const modeNamed = (said: unknown): Mode | undefined => { const x = String(said ?? "").trim().toLowerCase(), all = modes(); return all.find((m) => m.id === x) ?? all.find((m) => m.name.toLowerCase() === x); };
/** A mode by id or name as said ("work", "Work mode"). */
export const modeOf = (said: unknown): Mode | undefined => {
  const bare = (x: string) => x.replace(/\s+mode$/, ""), x = bare(String(said ?? "").trim().toLowerCase());
  return x ? modeNamed(said) ?? modeNamed(x) ?? modes().find((m) => bare(m.name.toLowerCase()) === x) : undefined; // "Study mode" may be the name itself
};
const on = () => read<On | null>(ON, null);
export const activeMode = (): Mode | undefined => {
  const o = on();
  return o ? modes().find((m) => m.id === o.id) : undefined;
};

type Run = (id: string, p: Record<string, unknown>) => Promise<{ ok: boolean; text: string }>;
const shell: Run = async (id, p) => {
  const c = await import("../../src/shell/commands");
  if (c.commandOf(id)?.destructive) return { ok: false, text: `${c.commandOf(id)!.title} needs you to say yes, so a mode doesn't run it` };
  if (id === "enter_mode" || id === "leave_mode") return { ok: false, text: "A mode doesn't switch modes" };
  return c.command(id, p);
};
const steps = async (s: Step[] | undefined, run: Run) => {
  const said: string[] = [];
  for (const x of s ?? []) said.push((await run(x.do, x.with ?? {}).catch((e) => ({ ok: false, text: inWords(e) }))).text);
  return said;
};
// a look change reloads Utopia (commands.ts pref), so it goes last, once the steps ran
const look = async (set: Record<string, string | null>) => {
  const todo = Object.entries(set).filter(([k, v]) => (ls().getItem(k) ?? null) !== v);
  if (todo.length) { const { pref } = await import("../../src/shell/commands"); for (const [k, v] of todo) pref(k, v, "Mode changed"); }
};
/** The Settings keys a mode sets, with the values it wants. */
const wants = (m: Mode): Record<string, string> => ({ ...(m.theme && { [THEME]: m.theme }), ...Object.fromEntries(Object.entries(m.look ?? {}).flatMap(([k, v]) => (v && k in LOOKS ? [[LOOKS[k as keyof typeof LOOKS], v]] : []))) });

/** What a mode replaced (an older saved state kept only the theme). */
const replaced = (o: On | null) => o?.was ?? (o?.theme !== undefined ? { [THEME]: o.theme } : {});
/** Switches a mode on (another one on is left first): its enter commands, then its theme. `by` says what switched it (a person, focus, a rule). */
export async function enterMode(said: unknown, by = "you", run: Run = shell): Promise<string> {
  const m = modeOf(said);
  if (!m) return `No mode ${String(said ?? "")}: yours are ${modes().map((x) => x.name).join(", ")}`;
  if (on()?.id === m.id) return `${m.name} is already on`;
  const old = replaced(on()), was = on()?.id ? await leaveMode(undefined, run, true) : "";
  const set = wants(m), at = Date.now(), own = Object.fromEntries(Object.keys(set).map((k) => [k, k in old ? old[k] : ls().getItem(k)]));
  const note = (w: NonNullable<On["was"]>) => ls().setItem(ON, JSON.stringify({ id: m.id, by, at, ...(Object.keys(w).length && { was: w }) } satisfies On));
  note({ ...old, ...own }); // closed during the commands below, leaving still puts back what the mode before changed
  tell();
  const said2 = await steps(m.enter, run);
  if (on()?.at === at) note(own);
  await look({ ...old, ...set }); // in one go: what the mode before changed and this one doesn't goes back
  return [was, `${m.name} is on`, ...said2].filter(Boolean).join(". ");
}
/** Switches the mode off (only `said` when named): its exit commands, then the theme it replaced. */
export async function leaveMode(said?: unknown, run: Run = shell, quietly = false): Promise<string> {
  const o = on(), m = activeMode();
  if (!o) return quietly ? "" : "No mode is on";
  if (said && modeOf(said)?.id !== o.id) return `${modeOf(said)?.name ?? String(said)} isn't on`;
  ls().removeItem(ON);
  tell();
  const said2 = await steps(m?.exit, run);
  if (!quietly) await look(replaced(o));
  return [`${m?.name ?? "The mode"} is off`, ...said2].join(". ");
}

/** What home shows in the mode on: its apps (all without a mode or a list). */
export const shownApps = <T extends { utopia: { id: string } }>(apps: T[]): T[] => {
  const a = activeMode()?.apps;
  return apps.filter((p) => mayOpen(p.utopia.id) && (!a?.length || a.includes(p.utopia.id)));
};
/** Whether home shows this app's widget in the mode on. */
export const showsWidget = (app: string) => { const m = activeMode(), w = m?.widgets; return mayOpen(app) && !plainHome() && (!w?.length || w.includes(app)); };
/** Whether the mode on keeps Home to the apps alone: no cards, no coming-up list, no widgets. */
export const plainHome = () => ruled("plain") || !!activeMode()?.plain;
/** One tap to less: bigger text, no banners, no widgets or cards. Made when asked for (commands.ts simple_mode), kept like any mode. */
export const SIMPLE: Mode = { id: "simple", name: "Simple", icon: "◻️", plain: true, quiet: true, look: { textScale: "large" } };
/** Whether the mode on holds back this app's notifications; an urgent one (attention.ts) always comes through. */
export const hushed = (app: string, urgency?: string) => { const m = activeMode(); return !!heldBy() || !mayOpen(app) || (urgency !== "urgent" && (ruled("quiet") || (!!m?.quiet && !(m.allow ?? []).includes(app)))); };

/**
 * An iPhone Focus with Utopia's filter (plugins/modes/UtopiaFocus.swift): iOS runs the filter when that Focus starts, with the mode
 * picked for it, and again with none when it ends. `mode` "" is the end: the mode it switched on goes off (not one you switched on yourself).
 */
export async function fromFocus(f: { mode: string; at: number }, run: Run = shell): Promise<string> {
  const SEEN = "utopia:focusSeen";
  if (!f.at || Number(ls().getItem(SEEN) ?? 0) >= f.at) return "";
  ls().setItem(SEEN, String(f.at));
  if (f.mode) return enterMode(f.mode, "focus", run);
  return on()?.by === "focus" ? leaveMode(undefined, run) : "";
}

/** A Workflows rule that switches a mode on (or off: `leave`) when its trigger fires: `when` and that kind's fields, as in flows.ts. */
export function addModeRule(said: unknown, trigger: Record<string, unknown> & { when: string }, leave = false) {
  const m = modeOf(said);
  if (!m) throw new Error(`No mode ${String(said ?? "")}`);
  if (!library.get("workflows")) throw new Error("Install Workflows first: it runs what switches a mode");
  const rule = { ...trigger, id: newId(), name: `${m.name} ${leave ? "off" : "on"}: ${trigger.when}${trigger.is ? ` ${String(trigger.is)}` : ""}`, steps: [{ command: leave ? "leave_mode" : "enter_mode", args: { mode: m.id } }], enabled: true };
  const out = library.change("workflows", (now) => ({ flows: [...(Array.isArray(now.flows) ? now.flows : []), rule as never] }));
  if (!out.ok) throw new Error(out.text);
  adopt((library.data("workflows")?.flows ?? []) as never);
  approve(rule, true); // the person's own: it doesn't wait for review
  return rule;
}

const followFocus = (s: OsState | null) => (s?.at ? fromFocus({ mode: s.mode ?? "", at: s.at }) : Promise.resolve(""));
/** A background run (background.ts): a Focus that changed while Utopia was closed switches its mode now. */
export const catchUpFocus = async () => void (await followFocus(await osState()));
/** While Utopia runs: iOS's Focus filter lists your modes, and a Focus that starts or ends switches its mode. Returns what stops it. */
export function startModes() {
  void look(fixedLook()); // what a manager fixed, should a sync have brought another choice
  tellModes(modes());
  const off = onMode(() => tellModes(modes())), os = startOsModes((s) => void followFocus(s));
  return () => (off(), os());
}
