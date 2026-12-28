// Crash reports (docs/guide/privacy.md): uncaught errors and rejected promises, scrubbed, grouped by their stack, kept on this device.
// Nothing leaves until you tap Send in Settings › Diagnostics, or turn on "Send automatically", and only where brand.json's `crash` points.
// An endpoint gets the report sealed to the brand's public key; a GitHub or mailto link opens prefilled for you to send yourself.
import { Linking, Platform } from "react-native";
import { shaHex } from "@utopia/util/hash";
import { BRAND } from "@utopia/util/brand";
import { crashKind } from "@utopia/util/brandErrors";
import { sealTo } from "@utopia/net/hookbox";
import { build, clean } from "@utopia/net/log";
import { netFetch } from "@utopia/net/fetch";
import { ls, readList } from "@utopia/util/store";
const fetch = netFetch("crash");

export type Crash = { id: string; name: string; msg: string; stack: string[]; count: number; first: number; last: number; build: string; os: string; sent?: number };
export type CrashTo = { kind: "github" | "mailto" | "endpoint"; to: string; key?: string };

const KEY = "utopia:crashes", AUTO = "utopia:crashes:auto", MAX = 30, FRAMES = 12;

/** Values out of free text: emails, phone numbers, tokens and keys, home folders (they name the user), long numbers. */
export const scrub = (s: string) =>
  s.replace(/\bBearer\s+\S+/gi, "[token]")
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[email]")
    .replace(/(?:file:\/\/)?(?:\/(?:Users|home|private\/var\/mobile)|[A-Za-z]:\\(?:Users|Documents and Settings))[/\\][^/\\\s:)]+/gi, "~")
    .replace(/\b(?:sk|pk|rk|ghp|gho|ghs|github_pat|xox[abpr]|AIza|ya29|eyJ)[\w.-]{8,}/g, "[token]")
    .replace(/\b(?=[\w-]*\d)(?=[\w-]*[a-z])[\w-]{16,}\b/gi, "[token]")
    .replace(/\+?\d[\d\s().-]{6,}\d/g, "[number]")
    .replace(/\d{4,}/g, "#");

/** One stack line as "at fn (file:line:col)": the file's name only (no folders, no query), values scrubbed. Null for noise. */
export function frame(line: string): string | null {
  const l = line.trim(), at = l.match(/([^\s()@]+):(\d+):(\d+)\)?$/);
  const fn = scrub((l.match(/^at\s+(?:async\s+)?([^\s(]+)\s+\(/) ?? l.match(/^([^@\s]+)@/))?.[1] ?? "");
  if (!at) return /^at\s/.test(l) && fn ? `at ${fn} (native)` : null;
  const file = scrub(at[1].replace(/[?#].*$/, "").split(/[/\\]/).pop() ?? "");
  return `at ${fn || "<anonymous>"} (${file}:${at[2]}:${at[3]})`;
}

/** What an error becomes: its kind, a message without values (log.ts clean, then scrub), its top frames. */
export function shape(e: unknown): Pick<Crash, "name" | "msg" | "stack"> {
  const err = e instanceof Error ? e : null, raw = err ? err.message : typeof e === "string" ? e : "Non-error thrown";
  const name = scrub(err?.name || "Error").slice(0, 40);
  const stack = (err?.stack ?? "").split("\n").map(frame).filter((f): f is string => !!f).slice(0, FRAMES);
  return { name, msg: scrub(clean(raw)), stack };
}

/** Same kind, message and functions/files (line numbers left out, so one bug groups across builds): same id. */
export const groupId = (c: Pick<Crash, "name" | "msg" | "stack">) =>
  shaHex([c.name, c.msg, ...c.stack.slice(0, 5).map((f) => f.replace(/:\d+:\d+\)$/, ")"))].join("\n"), 12);

export const crashes = () => readList<Crash>(KEY);
const save = (list: Crash[]) => {
  try { ls().setItem(KEY, JSON.stringify(list.slice(0, MAX))); } catch { /* a full disk must not crash the crash handler */ }
};

/** A browser's notice that a resize was delivered a frame late: nothing failed. Only these exact messages. */
const BENIGN = new Set(["ResizeObserver loop limit exceeded", "ResizeObserver loop completed with undelivered notifications."]);

/** Keeps one error: a known one counts up and moves to the top. Newest first, 30 groups. Never throws. */
export function record(e: unknown, now = Date.now()): Crash | null {
  try {
    if (BENIGN.has(e instanceof Error ? e.message : String(e))) return null;
    const s = shape(e), id = groupId(s), list = crashes(), old = list.find((c) => c.id === id);
    const c: Crash = old ? { ...old, count: old.count + 1, last: now, build: build(), sent: undefined } : { id, ...s, count: 1, first: now, last: now, build: build(), os: Platform.OS };
    save([c, ...list.filter((x) => x.id !== id)]);
    if (auto() && destination()?.kind === "endpoint") void send(c).catch(() => undefined);
    return c;
  } catch {
    return null;
  }
}

export const forget = (id?: string) => save(id ? crashes().filter((c) => c.id !== id) : []);
export const auto = () => ls()?.getItem(AUTO) === "1";
export const setAuto = (on: boolean) => (on ? ls().setItem(AUTO, "1") : ls().removeItem(AUTO));

/** Exactly the text that would be sent: nothing else is added on the way. */
export const report = (c: Crash) =>
  [`${BRAND.name} ${c.build} · ${c.os} · ${c.id}`, `${c.name}: ${c.msg}`, ...c.stack, `Seen ${c.count} time${c.count === 1 ? "" : "s"}, ${new Date(c.first).toISOString()} to ${new Date(c.last).toISOString()}`].join("\n");

/** Where brand.json's `crash.to` sends reports; null (the default) sends nothing anywhere. An endpoint without a key is refused too. */
export function destination(b: { crash?: { to: string; key?: string } } = BRAND): CrashTo | null {
  const kind = crashKind(b.crash);
  return kind && b.crash ? { kind, to: b.crash.to, key: b.crash.key } : null;
}

/** Sends one report where the brand says. GitHub and mail open prefilled: you press send there. An endpoint gets only {v, box}. */
export async function send(c: Crash, to = destination(), io: { open: (u: string) => Promise<unknown>; post: typeof fetch } = { open: (u) => Linking.openURL(u), post: (...a) => fetch(...a) }) {
  if (!to) throw new Error("This app has nowhere to send reports");
  const title = `Crash: ${c.name}: ${c.msg}`.slice(0, 120), body = report(c).slice(0, 6000), q = (o: Record<string, string>) => new URLSearchParams(o).toString().replace(/\+/g, "%20");
  if (to.kind === "github") await io.open(`${to.to}?${q({ title, body })}`);
  else if (to.kind === "mailto") await io.open(`${to.to}?${q({ subject: title, body })}`);
  else {
    const r = await io.post(to.to, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ v: 1, box: sealTo(to.key!, body) }) });
    if (!r.ok) throw new Error(`The report server said ${r.status}`);
  }
  save(crashes().map((x) => (x.id === c.id ? { ...x, sent: Date.now() } : x)));
}

type Handler = (e: unknown, fatal?: boolean) => void;
type RN = { ErrorUtils?: { getGlobalHandler: () => Handler; setGlobalHandler: (h: Handler) => void }; HermesInternal?: { enablePromiseRejectionTracker?: (o: { allRejections: boolean; onUnhandled: (id: number, e: unknown) => void }) => void } };
let on = false, up = false;
/** The first screen stands. */
export const screenUp = () => void (up = true);
/** Once, at start: every uncaught error and unhandled rejection is recorded; what already handled them still runs. A fatal one is handed on as that only until the first screen stands: there the phone goes back to the last good version, but later it would take every screen away and leave the app running empty, with what was being typed. */
export function catchCrashes() {
  if (on) return;
  on = true;
  const g = globalThis as typeof globalThis & RN;
  if (typeof g.addEventListener === "function" && Platform.OS === "web") {
    g.addEventListener("error", (ev: Event) => record((ev as ErrorEvent).error ?? (ev as ErrorEvent).message));
    g.addEventListener("unhandledrejection", (ev: Event) => record((ev as PromiseRejectionEvent).reason));
    return;
  }
  const prev = g.ErrorUtils?.getGlobalHandler();
  g.ErrorUtils?.setGlobalHandler((e, fatal) => (record(e), prev?.(e, fatal && !up)));
  g.HermesInternal?.enablePromiseRejectionTracker?.({ allRejections: true, onUnhandled: (_id, e) => (record(e), __DEV__ && console.warn("Unhandled promise rejection", e)) });
}
