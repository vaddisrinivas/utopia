import { localDay } from "./date";
/** Resolves after `ms` milliseconds. */
export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Rejects with `msg` if `p` has not settled within `ms`. */
export const timeout = <T,>(p: Promise<T>, ms: number, msg: string): Promise<T> => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error(msg)), ms))]);

/** How long ago `at` was, for asking or trying again: a time that lies ahead was written under a wrong clock and counts as long ago. */
export const since = (at: number, now: number) => (at > now ? Infinity : now - at);

/** The dates this device was on: today's, how many were ever counted, and the last 400 with their number. A clock that goes back shows that the later dates had not come: they no longer count. */
export type Days = { day: string; n: number; seen?: Record<string, number> };
export const newDay = (was: Days | undefined, day: string): Days => {
  const had = Object.entries(was?.seen ?? {}).filter(([d]) => d < day).slice(-399), n = was?.seen?.[day] ?? (was?.n ?? 0) + 1;
  return { day, n: Math.max(n, was?.n ?? 0), seen: Object.fromEntries([...had, [day, n]]) };
};
const WEEK = 7 * 864e5;
/** Whether what was put away `at`, when `n` dates had been counted, may go for good: this device was on for `days` whole days since, today left out, so with today's date right it is never too early.
 * Only dates at most a week after another one count, so starts under dates far apart add none. In doubt it stays. */
export const over = (put: { at: number; n?: number }, days: number, { day, seen = {} }: Days) => {
  const at = localDay(put.at), from = at > day ? "" : at, dates = Object.keys(seen), near = (d: string) => dates.some((e) => e < d && Date.parse(d) - Date.parse(e) <= WEEK);
  return dates.filter((d) => seen[d] > (put.n ?? 0) && d > from && d < day && near(d)).length >= days;
};

const last = new Map<string, number>();
/** Whether this run has lasted ten minutes since `key` last counted a day: moving the clock on again and again within a minute is no day. The first in a run counts, for nothing is known of the time before it. */
export function reallyPassed(key: string, now = performance.now()): boolean {
  const was = last.get(key);
  if (was !== undefined && now - was < 6e5) return false;
  last.set(key, now);
  return true;
}
/** The count after a round on `local`, this device's own date. `said` is the date by a clock its holder can't move (the relay's): only that counts then, and it puts a date right that a wrong clock left. Without one the ten minutes above have to do. */
export function counted(was: Days | undefined, local: string, said: string, key: string): Days {
  const day = said || local;
  if (!was) return reallyPassed(key), { day, n: 1 };
  if (said) { // an older date is the new day and counts nothing (one far ahead would stop the count for years); a date that was here before doesn't count again
    const seen = { [was.day]: 1, ...was.seen };
    return said === was.day ? was : { day, n: was.n + (said > was.day && !seen[said] ? 1 : 0), seen: Object.fromEntries([...Object.entries(seen), [said, 1] as const].slice(-100)) };
  }
  return day > was.day && reallyPassed(key) ? { day, n: was.n + 1 } : was;
}
