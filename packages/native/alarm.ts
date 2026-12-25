// Alarms that ring through the silent switch and Do Not Disturb where the system allows it (natives alarmSet, alarmCancel): AlarmKit on iPhone with iOS 26, the phone's alarm clock on Android
// (modules/utopia-device), kept across a restart. Everywhere else it is a reminder (reminders.ts), and the answer's `mode` says which.
import { UserError } from "@utopia/util/say";
import type { Call } from "./registry";
import { alarmTurn, driver, shownFor } from "./deviceModule";
import { isAndroid } from "@utopia/util/platform";

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"], DAY = 86_400_000;
/** Weekdays as 0 (Sunday) to 6: numbers or names ("mon", "Tuesday"); none means once. */
export const weekdaysOf = (v: unknown): number[] => [...new Set((Array.isArray(v) ? v : v == null || v === "" ? [] : [v]).map((d) => (typeof d === "number" ? d : /^\d$/.test(String(d)) ? Number(d) : DAYS.indexOf(String(d).slice(0, 3).toLowerCase()))).filter((d) => d >= 0 && d <= 6))].sort();
/** When it rings first, in ms: a date and time, or "07:30" (the next time that is on the clock); with `days`, the first of them from then on. */
export function alarmTime(at: unknown, days: number[] = [], now = new Date()): number {
  const hm = /^(\d{1,2}):(\d{2})$/.exec(String(at ?? "").trim()), d = hm ? new Date(now) : new Date(typeof at === "number" ? at : String(at ?? "").trim());
  if (hm) d.setHours(Number(hm[1]), Number(hm[2]), 0, 0);
  if (!Number.isFinite(+d) || (hm && (Number(hm[1]) > 23 || Number(hm[2]) > 59))) throw new UserError("An alarm needs a time: 07:30, or a date and a time");
  if (days.length && +d < +now - DAY) d.setFullYear(now.getFullYear(), now.getMonth(), now.getDate());
  for (let k = 0; k < 9 && ((+d <= +now && (hm || days.length)) || (days.length && !days.includes(d.getDay()))); k++) d.setDate(d.getDate() + 1); // by date, not 24 hours: the clock time holds across a change to summer time
  if (+d <= +now) throw new UserError("That time has passed: an alarm needs a time to come");
  return +d;
}
const idOf = (c: Call) => String(c.a.id || "alarm"), full = (app: string, id: string) => `${app}:${id}`;
const remind = async (a: Record<string, unknown>, app: string) => (await import("./reminders")).remind(a, app);

export const ops = {
  alarmSet: async (c: Call) => {
    const id = idOf(c), days = weekdaysOf(c.a.days), at = alarmTime(c.a.at, days), title = shownFor(c.app) ?? String(c.a.title ?? "Alarm"), m = driver.device(), can = m?.alarms() ?? "none";
    if (can === "none") {
      await remind({ id: `alarm-${id}`, title, at: new Date(at).toISOString(), urgency: "urgent", ...(days.length && { repeat: days.map((d) => DAYS[d]) }) }, c.app);
      return { id, at, mode: "notification" };
    }
    if (isAndroid()) {
      const N = await import("expo-notifications");
      if (!(await N.requestPermissionsAsync()).granted) throw new UserError("Notifications are turned off for Utopia in Settings"); // no notification, no sound
      if (can === "denied") { await N.requestExactAlarmPermissionsAsync(); throw new UserError("Turn on Alarms & reminders for Utopia, then set the alarm again"); }
    }
    await alarmTurn(() => m!.alarmSet(full(c.app, id), at, shownFor(c.app) ?? title, days.map((d) => d + 1)));
    return { id, at, mode: "alarm" };
  },
  alarmCancel: async (c: Call) => {
    await alarmTurn(async () => driver.device()?.alarmCancel(full(c.app, idOf(c))));
    await remind({ cancel: `alarm-${idOf(c)}` }, c.app);
    return true;
  },
};
export const forget = async (app: string) => {
  const m = driver.device();
  for (const id of (await m?.alarmIds()) ?? []) if (id.startsWith(`${app}:`)) await alarmTurn(() => m!.alarmCancel(id));
};
