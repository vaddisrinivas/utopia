/**
 * One calendar for everything that repeats (ADR 0159): reminders, an app's schedule, agents, the automatic backup, `nextDate` and Notion's formulas.
 * It counts on the clock ("9 in the morning, a month on"), so a clock time is written here as if it were UTC and turned into a moment last.
 */
export type Unit = "day" | "week" | "month" | "year";
export const HOUR = 36e5, DAY = 864e5;
const LONGEST: Record<Unit, number> = { day: DAY, week: 7 * DAY, month: 31 * DAY, year: 366 * DAY };

/** The clock time `t` shows here, written as if it were UTC. */
export const clockOf = (t: number) => t - new Date(t).getTimezoneOffset() * 6e4;
/** The moment a clock time is here. A skipped time moves on by the gap; a repeated one is the first. */
export const momentOf = (wall: number) => { const d = new Date(wall); return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()).getTime(); };

/** A clock time `n` units on; a month or year from the 31st (or 29 Feb) lands on the last day there is. */
export function step(wall: number, unit: Unit, n: number): number {
  const d = new Date(wall), day = d.getUTCDate();
  if (unit === "day" || unit === "week") return d.setUTCDate(day + n * (unit === "week" ? 7 : 1));
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n * (unit === "year" ? 12 : 1));
  return d.setUTCDate(Math.min(day, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()));
}

/** A series: its first clock time, then every `n` units, or the listed weekdays (0 = Sunday, at least one). */
export type Series = { start: number; every: Unit | number[]; n?: number };
/** The first moment of the series after `t`; NaN when that is past the last date there is. `at` says which moment a clock time stands for (another zone, some time ahead); here, else. */
export function nextAfter({ start, every, n = 1 }: Series, t: number, at: (wall: number) => number = momentOf): number {
  const days = Array.isArray(every) ? every : undefined, unit = Array.isArray(every) ? "day" : every;
  for (let k = Math.max(0, Math.floor((t - at(start)) / (LONGEST[unit] * n)) - 1); ; k++) { // a guess never past the answer: walk on from it
    const wall = step(start, unit, k * n);
    if (days && !Number.isNaN(wall) && !days.includes(new Date(wall).getUTCDay())) continue;
    const m = at(wall);
    if (!(m <= t)) return m;
  }
}

/** The latest time at or before `now` a schedule entry was due (every hour at `m`, every day, on `days`, or on the 1st); -Infinity if none in the last month. */
export function lastDue(s: { every: string; h: number; m: number; days?: number[] }, now: number): number {
  const today = clockOf(now), hour = new Date(today).getUTCHours(), midnight = today - (((today % DAY) + DAY) % DAY);
  for (let back = 0; back < 32; back++) {
    const day = step(midnight, "day", -back), d = new Date(day);
    if (s.days ? !s.days.includes(d.getUTCDay()) : s.every === "month" && d.getUTCDate() !== 1) continue;
    const h = s.every !== "hour" ? s.h : back ? 23 : hour;
    for (const hh of s.every === "hour" && h > 0 ? [h, h - 1] : [h]) {
      const t = momentOf(day + hh * HOUR + s.m * 6e4);
      if (t <= now) return t;
    }
  }
  return -Infinity;
}

/** One `every` has passed since `last`, less `slack`: whoever looks once a minute never looks at the very moment. A `last` that lies ahead was written under a wrong clock: it has passed. */
export const passed = (last: number, every: Unit | "hour", now: number, slack: number) => last > now || now >= (every === "hour" ? last + HOUR : momentOf(step(clockOf(last), every, 1))) - slack;
