// What reaches you and why (docs/guide/notifications.md). Pure rules, no OS: reminders.ts hands the OS what these allow, the inbox shows what they say.
export type Urgency = "urgent" | "normal" | "low";
/** `urgent` breaks through a quiet mode and the day's limit; `low` never interrupts (the day's digest and the inbox list it); anything else is `normal`. */
export const urgencyOf = (v: unknown): Urgency => (v === "urgent" || v === "low" ? v : "normal");
/** Where an inbox note came from, kept as data so the inbox says it in the person's language ("Set by Habits: every day at 09:00"). */
export type Source = { kind: "reminder" | "workflow" | "schedule" | "system"; id?: string; due?: number; repeat?: string };

/** Interruptions a day, in total, before the rest wait in the inbox (urgent ones always come). */
export const DAY_CAP = 8;
const day = (t: number) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
/** Which of `list` pass the day's budget: the first `cap` normal ones of each day (by time), none of the low ones; urgent ones always. The rest are listed in the inbox only. */
export function overCap<T extends { at: number; urgency?: Urgency }>(list: T[], cap = DAY_CAP): Set<T> {
  const used = new Map<string, number>(), over = new Set<T>();
  for (const x of [...list].sort((a, b) => a.at - b.at)) {
    if (x.urgency === "urgent") continue;
    if (x.urgency === "low") { over.add(x); continue; }
    const k = day(x.at), n = used.get(k) ?? 0;
    used.set(k, n + 1);
    if (n >= cap) over.add(x);
  }
  return over;
}

/** One summary for the quiet ones due in a day: "3 reminders: Habits ×2, Plants". Null when there are none. */
export function digestOf(items: { app: string }[], name: (app: string) => string): { count: number; apps: string } | null {
  if (!items.length) return null;
  const by = new Map<string, number>();
  for (const i of items) by.set(i.app, (by.get(i.app) ?? 0) + 1);
  return { count: items.length, apps: [...by].map(([a, n]) => (n > 1 ? `${name(a)} ×${n}` : name(a))).join(", ") };
}
/** When a day's digest comes: 18:00 that day, or at once-ish (the next minute) when it is already past. */
export const digestAt = (t: number, now: number) => Math.max(new Date(t).setHours(18, 0, 0, 0), now + 6e4);

/** A note that is over (a notice about something that has passed or been done) is dropped when the inbox is read. */
export const alive = (n: { expires?: number }, now = Date.now()) => !n.expires || n.expires > now;
/** Reminder notices are good for 3 days after they came due: later they are history, not news. */
export const NOTICE_DAYS = 3;

/** Why one reminder did not come (or will not): the reasons that hold, as codes the screen puts in words, most likely first. Empty: nothing is in the way. */
export type Why = { granted: boolean | null; platform: "phone" | "web" | "mac" | "none"; hushed: boolean; scheduled: boolean; over: boolean; low: boolean; past: boolean };
export function whyNot(s: Why): ("off" | "unsupported" | "quiet" | "never" | "capped" | "digest" | "past")[] {
  const out: ReturnType<typeof whyNot> = [];
  if (s.past) out.push("past");
  if (s.granted === false) out.push("off");
  if (s.platform === "none") out.push("unsupported");
  if (s.hushed) out.push("quiet");
  if (s.low) out.push("digest");
  if (s.over) out.push("capped");
  if (!s.scheduled && !s.past && !s.low && !s.over && s.platform !== "web") out.push("never");
  return out;
}
