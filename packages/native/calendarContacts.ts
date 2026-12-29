// The phone's calendar and contacts: the natives that read or add events and pick a contact, and the repeat <-> RRULE bridge they use.
import { notAllowed } from "@utopia/util/say";
import * as Calendar from "expo-calendar/legacy";
import { hhmm, ymd } from "@utopia/util/date";
import * as Contacts from "expo-contacts/legacy";
import { parseRule, ruleText, writeIcs, type Rule } from "@utopia/blocks/calendar";
import { loadIcal } from "@utopia/blocks/ical";
import { requireOptionalNativeModule } from "expo";
import { defineNative, type Call } from "./registry";
import { when } from "./reminders";
import { shownFor } from "./deviceModule";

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
  const r: Rule = { freq: f, interval: x.interval || 1, ...(x.occurrence ? { count: x.occurrence } : {}), ...(x.endDate ? { until: ymd(new Date(x.endDate)) } : {}),
    ...(x.daysOfTheWeek?.length ? { byday: x.daysOfTheWeek.map((d) => ({ n: d.weekNumber ?? 0, d: d.dayOfTheWeek - 1 })) } : {}), ...(x.daysOfTheMonth?.length ? { bymonthday: x.daysOfTheMonth } : {}), ...(x.monthsOfTheYear?.length ? { bymonth: x.monthsOfTheYear.map(Number) } : {}) };
  return ruleText(r);
};
// Android: expo-calendar knows only how often, how long and until when; the days ("Monday, Wednesday, Friday") are lost both ways. modules/utopia-voice reads and hands over the rule itself.
const rules = () => requireOptionalNativeModule<{ eventRules?(ids: string[]): Record<string, string>; insertEvent?(event: { title: string; begin: number; end: number; rule: string; notes: string; place: string; allDay: boolean; tz: string }): boolean }>("UtopiaVoice");
/** The end of a repeat is a day here and a moment (UTC) on the phone. */
const fromPhone = (text: string) => { const r = parseRule(text.replace(/UNTIL=(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z/, (_, y, m, d, h, i, s) => `UNTIL=${ymd(new Date(Date.UTC(+y, +m - 1, +d, +h, +i, +s))).replace(/-/g, "")}`)); return r ? ruleText(r) : ""; };
const toPhone = (r: Rule) => ruleText(r).replace(/UNTIL=\d+/, () => `UNTIL=${new Date(`${r.until}T23:59:59`).toISOString().replace(/[-:]|\.\d+/g, "")}`);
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
/** The phone's calendar is out of an erase's reach: of an app that may not be shown there it gets the name and no word of an entry. */
const named = (a: Call["a"], app: string): Call["a"] => (shownFor(app) ? { ...a, title: shownFor(app), notes: undefined, place: undefined } : a);
defineNative("addEvent", { run: async ({ a: said, app, web }: Call) => {
{
  const a = named(said, app);
  const start = when(a.at ?? a.start ?? new Date().toISOString()), end = new Date(start.getTime() + (Number(a.minutes) || 60) * 6e4);
  const title = String(a.title ?? "Event");
  if (web) {
    // the same writer as the app's own export: repeat, all-day, place and escaping
    await loadIcal();
    const typed = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(String(a.at ?? a.start ?? "")); // already in the event's zone
    const event = { id: String(Date.now()), title, date: typed?.[1] ?? ymd(start), time: a.allDay === true ? "" : typed?.[2] ?? hhmm(start.getHours() * 60 + start.getMinutes()), mins: Number(a.minutes) || 60, rule: a.rule, place: a.place, notes: a.notes, tz: typed ? a.tz : "" };
    const ics = writeIcs([event]);
    Object.assign(document.createElement("a"), { href: `data:text/calendar,${encodeURIComponent(ics)}`, download: "event.ics" }).click();
    return true; // apps ask `if` on this answer: a word would count as no
  }
  const rule = parseRule(a.rule), phone = rule && rules();
  if (phone?.insertEvent) return void phone.insertEvent({ title, begin: start.getTime(), end: end.getTime(), rule: toPhone(rule!), notes: String(a.notes ?? ""), place: String(a.place ?? ""), allDay: a.allDay === true, tz: String(a.tz ?? "") }); // Android never says whether the person saved it
  const r = await Calendar.createEventInCalendarAsync({ title, startDate: start, endDate: end, notes: a.notes ? String(a.notes) : undefined, location: a.place ? String(a.place) : undefined, allDay: a.allDay === true || undefined, timeZone: a.tz ? String(a.tz) : undefined, recurrenceRule: recurrence(a.rule) });
  return r.action === "saved" ? true : undefined;
}
} });
defineNative("events", { run: async ({ a, web }: Call) => {
{
  if (web) throw new Error("Reading your calendar needs the Utopia phone app");
  if ((await Calendar.requestCalendarPermissionsAsync()).status !== "granted") throw notAllowed("calendar");
  const ids = (await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT)).map((x) => x.id);
  const list = await Calendar.getEventsAsync(ids, new Date(Date.now() - (Number(a.back) || 0) * 864e5), new Date(Date.now() + (Number(a.days) || 7) * 864e5));
  const repeats = list.filter((e) => e.recurrenceRule).map((e) => e.id), whole = repeats.length ? rules()?.eventRules?.([...new Set(repeats)]) : undefined;
  const max = Math.min(500, Number(a.max) || 50), seen = new Set<string>();
  return list
    .map((e) => ({ id: e.id, title: e.title, start: new Date(e.startDate).toISOString(), end: new Date(e.endDate).toISOString(), place: e.location ?? "", allDay: !!e.allDay, notes: e.notes ?? "", updated: e.lastModifiedDate ? new Date(e.lastModifiedDate).toISOString() : "", rule: whole?.[e.id] ? fromPhone(whole[e.id]) : rrule(e.recurrenceRule) }))
    .sort((x, y) => x.start.localeCompare(y.start))
    // asked for the most there is (the calendar import): a repeating series counts once, so daily ones don't crowd out the rest
    .filter((x) => max < 500 || !x.rule || (!seen.has(x.id) && !!seen.add(x.id))).slice(0, max);
}
} });
