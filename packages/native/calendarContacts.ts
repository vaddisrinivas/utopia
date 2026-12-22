// The phone's calendar and contacts: the natives that read or add events and pick a contact, and the repeat <-> RRULE bridge they use.
import * as Calendar from "expo-calendar/legacy";
import { utcDay } from "@utopia/util/date";
import * as Contacts from "expo-contacts/legacy";
import { parseRule, ruleText, type Rule } from "@utopia/blocks/calendar";
import { defineNative, type Call } from "./registry";
import { when } from "./reminders";

// The phone calendar's repeat (expo-calendar) and an RRULE, both ways: what one can say that the other can (no BYSETPOS on a phone).
const FREQ = { DAILY: "daily", WEEKLY: "weekly", MONTHLY: "monthly", YEARLY: "yearly" } as Record<Rule["freq"], Calendar.Frequency>; // Calendar.Frequency's values, without reading it at load
const recurrence = (rule: unknown): Calendar.RecurrenceRule | undefined => {
  const r = parseRule(rule);
  return r ? { frequency: FREQ[r.freq], interval: r.interval, ...(r.count ? { occurrence: r.count } : {}), ...(r.until ? { endDate: `${r.until}T23:59:59` } : {}),
    ...(r.byday?.length ? { daysOfTheWeek: r.byday.map((b) => ({ dayOfTheWeek: b.d + 1, ...(b.n ? { weekNumber: b.n } : {}) })) } : {}), ...(r.bymonthday?.length ? { daysOfTheMonth: r.bymonthday } : {}), ...(r.bymonth?.length ? { monthsOfTheYear: r.bymonth } : {}) } : undefined;
};
const rrule = (x: Calendar.RecurrenceRule | null | undefined): string => {
  const f = x && (Object.keys(FREQ) as (keyof typeof FREQ)[]).find((k) => FREQ[k] === x.frequency);
  if (!x || !f) return "";
  const r: Rule = { freq: f, interval: x.interval || 1, ...(x.occurrence ? { count: x.occurrence } : {}), ...(x.endDate ? { until: utcDay(new Date(x.endDate)) } : {}),
    ...(x.daysOfTheWeek?.length ? { byday: x.daysOfTheWeek.map((d) => ({ n: d.weekNumber ?? 0, d: d.dayOfTheWeek - 1 })) } : {}), ...(x.daysOfTheMonth?.length ? { bymonthday: x.daysOfTheMonth } : {}), ...(x.monthsOfTheYear?.length ? { bymonth: x.monthsOfTheYear.map(Number) } : {}) };
  return ruleText(r);
};
defineNative("pickContact", { run: async ({ web }: Call) => {
{
  if (web) {
    const nav = navigator as unknown as { contacts?: { select: (f: string[]) => Promise<{ name?: string[]; tel?: string[]; email?: string[] }[]> } };
    if (!nav.contacts) throw new Error("Contact picking isn't available in this browser");
    const [c] = await nav.contacts.select(["name", "tel", "email"]);
    return c && { name: c.name?.[0] ?? "", phone: c.tel?.[0] ?? "", email: c.email?.[0] ?? "" };
  }
  const c = await Contacts.presentContactPickerAsync();
  return c ? { name: c.name || [c.firstName, c.lastName].filter(Boolean).join(" "), phone: c.phoneNumbers?.[0]?.number ?? "", email: c.emails?.[0]?.email ?? "" } : undefined;
}
} });
defineNative("addEvent", { run: async ({ a, text, web }: Call) => {
{
  const start = when(a.at ?? a.start ?? new Date().toISOString()), end = new Date(start.getTime() + (Number(a.minutes) || 60) * 6e4);
  const title = String(a.title ?? "Event");
  if (web) {
    const t = (d: Date) => d.toISOString().replace(/[-:]|\.\d+/g, "");
    const ics = `BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nUID:${Date.now()}@utopia\nDTSTAMP:${t(new Date())}\nDTSTART:${t(start)}\nDTEND:${t(end)}\nSUMMARY:${title}\nDESCRIPTION:${String(a.notes ?? "")}\nEND:VEVENT\nEND:VCALENDAR`;
    Object.assign(document.createElement("a"), { href: `data:text/calendar,${encodeURIComponent(ics)}`, download: "event.ics" }).click();
    return "added";
  }
  const r = await Calendar.createEventInCalendarAsync({ title, startDate: start, endDate: end, notes: a.notes ? String(a.notes) : undefined, location: a.place ? String(a.place) : undefined, allDay: a.allDay === true || undefined, timeZone: a.tz ? String(a.tz) : undefined, recurrenceRule: recurrence(a.rule) });
  return r.action === "saved" ? "added" : undefined;
}
} });
defineNative("events", { run: async ({ a, web }: Call) => {
{
  if (web) throw new Error("Reading your calendar needs the Utopia phone app");
  if ((await Calendar.requestCalendarPermissionsAsync()).status !== "granted") throw new Error("Calendar is turned off for Utopia in Settings");
  const ids = (await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT)).map((x) => x.id);
  const list = await Calendar.getEventsAsync(ids, new Date(Date.now() - (Number(a.back) || 0) * 864e5), new Date(Date.now() + (Number(a.days) || 7) * 864e5));
  return list
    .map((e) => ({ id: e.id, title: e.title, start: new Date(e.startDate).toISOString(), end: new Date(e.endDate).toISOString(), place: e.location ?? "", allDay: !!e.allDay, notes: e.notes ?? "", updated: e.lastModifiedDate ? new Date(e.lastModifiedDate).toISOString() : "", rule: rrule(e.recurrenceRule) }))
    .sort((x, y) => x.start.localeCompare(y.start)).slice(0, Math.min(500, Number(a.max) || 50));
}
} });
