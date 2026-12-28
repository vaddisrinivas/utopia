// Money and appointments that were lost or shown wrong (packages/blocks/bank.ts and calendar.ts).
import { beforeAll, expect, it } from "vitest";
import { markDupes, parseBankCsv, parseOfx, parseStatement } from "@utopia/blocks/bank";
import { fromGoogle, importIcs, mergeSync, moveOne, occurrences, parseRule, readIcs, ruleDates, toGoogle, writeIcs } from "@utopia/blocks/calendar";
import { loadIcal } from "@utopia/blocks/ical";

beforeAll(async () => { await loadIcal(); });
const NY = "America/New_York";
const ics = (head: string, ...events: string[]) => ["BEGIN:VCALENDAR", ...(head ? [head] : []), ...events.flatMap((e) => ["BEGIN:VEVENT", ...e.split("|"), "END:VEVENT"]), "END:VCALENDAR", ""].join("\r\n");
const series = { id: "s", uid: "s@x", title: "Class", date: "2026-12-07", time: "10:00", mins: 60, tz: NY, rule: "FREQ=WEEKLY", updated: "2026-12-01T00:00:00Z" };
const shown = (e: unknown[], from: string, to: string) => occurrences(e, from, to, NY).map((o) => `${o.date} ${o.time}`);

it("two payments of the same amount with different bank ids are two, in the next statement too", () => {
  const line = (id: string, day: string, name: string) => `<STMTTRN><DTPOSTED>${day}<TRNAMT>-4.50<FITID>${id}<NAME>${name}</STMTTRN>`;
  const last = parseOfx(line("1", "20261206", "BLUE CUP")).map((r) => ({ ...r, id: "e1", amount: 4.5 }));
  expect(markDupes(parseOfx(line("2", "20261207", "BLUE CUP") + line("3", "20261208", "BUS") + line("1", "20261206", "BLUE CUP")), last).map((r) => r.dup)).toEqual([false, false, true]);
  const csv = (...l: string[]) => parseBankCsv(["Date,Description,Amount", ...l].join("\n")), dups = (rows: ReturnType<typeof csv>, had: ReturnType<typeof csv>) => markDupes(rows, had).map((r) => r.dup);
  expect(dups(csv("12/08/2026,Coffee,-4.50"), last)).toEqual([true]); // the same account as another kind of file: only the amount and day can say
  // a CSV line has no id of its bank: pending then booked, or a payee in other words, is the same payment
  expect(dups(csv("12/08/2026,COFFEE BAR 12,-4.50"), csv("12/07/2026,Pending: Coffee,-4.50"))).toEqual([true]);
  expect(dups(csv("12/07/2026,Coffee,-4.50", "12/08/2026,Coffee,-4.50"), csv("12/07/2026,Coffee,-4.50"))).toEqual([true, false]); // the first is in this file under its own name
  // a bank that gives a line a new id: the file covers the day and no longer has the old one
  expect(dups(parseOfx(line("9", "20261206", "BLUE CUP")), last)).toEqual([true]);
  expect(dups(parseOfx(line("8", "20261205", "BUS") + line("9", "20261207", "BLUE CUP")), last)).toEqual([true, false]);
});

it("only the person's own choice turns the signs of a file: a guessed layout never does", () => {
  const csv = "Date,Description,Amount\n12/01/2026,EXAMPLE AIRLINES,350.00\n12/02/2026,CAFE,4.00\n12/03/2026,ONLINE PAYMENT - THANK YOU,-354.00\n", read = (o: object) => parseBankCsv(csv, o).map((r) => r.amount);
  expect(read({})).toEqual([350, 4, -354]);
  expect(read({ preset: "amex" })).toEqual([-350, -4, 354]);
  expect(read({ flip: true })).toEqual([-350, -4, 354]);
});

it("a sync with Google keeps the moved showings and the link that Google was never sent", () => {
  const mine = { ...series, src: "google", gid: "g", link: "https://example.com/room", moved: { "2026-12-14": { date: "2026-12-15", time: "11:00", mins: 60 } } };
  const google = (more: object[] = []) => fromGoogle([{ id: "g", iCalUID: "s@x", summary: "Class", updated: "2026-12-10T00:00:00Z", start: { dateTime: "2026-12-07T10:00:00-05:00", timeZone: NY }, end: { dateTime: "2026-12-07T11:00:00-05:00" }, recurrence: ["RRULE:FREQ=WEEKLY"] }, ...more], NY);
  const one = mergeSync([mine], google(), "google", "2026-12-09T00:00:00Z");
  expect(one.events[0]).toMatchObject({ link: mine.link, moved: mine.moved });
  expect(one.stats.updated).toBe(0);
  const there = { id: "g_1", recurringEventId: "g", summary: "Class", originalStartTime: { dateTime: "2026-12-21T10:00:00-05:00" }, start: { dateTime: "2026-12-22T10:00:00-05:00" }, end: { dateTime: "2026-12-22T11:00:00-05:00" } };
  expect(Object.keys(mergeSync([mine], google([there]), "google", "2026-12-09T00:00:00Z").events[0].moved as object).sort()).toEqual(["2026-12-14", "2026-12-21"]);
  // a CalDAV file carries both, so there a missing one was taken away
  const dav = mergeSync([{ ...mine, src: "caldav" }], readIcs(writeIcs([{ ...series, updated: "2026-12-10T00:00:00Z" }]), NY), "caldav", "2026-12-09T00:00:00Z").events[0];
  expect([dav.link, dav.moved]).toEqual([undefined, undefined]);
});

it("a file that calls off one showing takes out that showing, not the series", () => {
  const off = "UID:s@x|RECURRENCE-ID;TZID=America/New_York:20261214T100000|DTSTART;TZID=America/New_York:20261214T100000|SUMMARY:Class";
  for (const text of [ics("METHOD:CANCEL", off), ics("METHOD:CANCEL", `${off}|STATUS:CANCELLED`), ics("", `${off}|STATUS:CANCELLED`)]) {
    const r = importIcs([series], text, NY);
    expect(shown(r.events, "2026-12-07", "2026-12-21")).toEqual(["2026-12-07 10:00", "2026-12-21 10:00"]);
    expect(r.stats.removed).toBe(1);
  }
  expect(importIcs([series], ics("METHOD:CANCEL", "UID:s@x|DTSTART:20261207T150000Z|SUMMARY:Class"), NY).events).toEqual([]);
  expect(readIcs(ics("", `${off}|STATUS:CANCELLED`), NY)).toEqual([]);
});

it("a file with one changed showing moves it in the series already here", () => {
  const text = ics("METHOD:REQUEST", "UID:s@x|RECURRENCE-ID;TZID=America/New_York:20261214T100000|DTSTART:20261215T170000Z|DTEND:20261215T173000Z|SUMMARY:Class");
  const r = importIcs([series], text, NY), kept = { ...series, tz: "Europe/Paris", time: "16:00" };
  expect(shown(r.events, "2026-12-07", "2026-12-21")).toEqual(["2026-12-07 10:00", "2026-12-15 12:00", "2026-12-21 10:00"]);
  expect(r.stats).toMatchObject({ added: 0, updated: 1 });
  expect(shown(importIcs([kept], text, NY).events, "2026-12-15", "2026-12-15")).toEqual(["2026-12-15 12:00"]); // the series is kept in another zone
  expect(importIcs([], text, NY).events).toHaveLength(1); // no series here: the showing on its own
});

it("a showing moved far from its day is drawn on its new day", () => {
  const e = { ...series, moved: { "2026-12-14": { date: "2027-01-13", time: "09:00" }, "2027-03-01": { date: "2026-12-09", time: "08:00" }, "2026-12-16": { date: "2027-01-13", time: "07:00" } } };
  expect(shown([e], "2027-01-13", "2027-01-13")).toEqual(["2027-01-13 09:00"]); // 16 December is no day of this series
  expect(shown([e], "2026-12-09", "2026-12-09")).toEqual(["2026-12-09 08:00"]);
  expect(shown([{ ...e, except: ["2026-12-14"] }], "2027-01-13", "2027-01-13")).toEqual([]);
  expect(shown([e], "2026-12-07", "2027-01-13").filter((d) => d.endsWith("09:00"))).toHaveLength(1);
});

it("a Google series that ends at an instant ends on that day in its own zone", () => {
  const [e] = fromGoogle([{ id: "g", start: { dateTime: "2026-12-07T19:00:00-08:00", timeZone: "America/Los_Angeles" }, end: { dateTime: "2026-12-07T20:00:00-08:00" }, recurrence: ["RRULE:FREQ=DAILY;UNTIL=20261210T075959Z"] }], NY);
  expect(e.rule).toBe("FREQ=DAILY;UNTIL=20261209");
});

it("a moved showing of an event of several days ends as many days after its new start", () => {
  const trip = { id: "t", title: "Trip", date: "2026-12-01", end: "2026-12-03", time: "", rule: "FREQ=MONTHLY", moved: { "2027-01-01": { date: "2027-01-05" } } };
  const text = writeIcs([trip]);
  expect(text).toContain("DTSTART;VALUE=DATE:20270105\r\nDTEND;VALUE=DATE:20270108");
  expect(text).toContain("DTSTART;VALUE=DATE:20261201\r\nDTEND;VALUE=DATE:20261204");
});

it("a card's file first read with the wrong signs is not added again with the right ones", () => {
  const csv = "Date,Description,Amount\n12/01/2026,AIRLINE,350.00\n12/02/2026,CAFE,4.00\n12/02/2026,CAFE,4.00\n", wrong = parseBankCsv(csv);
  expect(markDupes(parseBankCsv(csv, { preset: "amex" }), wrong).map((r) => r.dup)).toEqual([true, true, true]);
  // a part of the month first, guessed; then all of it, guessed again or with the layout picked
  const all = `${csv}12/03/2026,CAFE,4.00\n12/04/2026,ONLINE PAYMENT - THANK YOU,-362.00\n`;
  for (const o of [{}, { preset: "amex" }]) {
    const got = markDupes(parseStatement(all, o), wrong);
    expect(got.map((r) => [r.date.slice(8), Math.abs(r.amount), r.dup])).toEqual([["04", 362, false], ["03", 4, false], ["02", 4, true], ["02", 4, true], ["01", 350, true]]);
  }
});

it("a rule that never comes up is given up on soon, and a rare one is still found", () => {
  const never = ["DAILY;BYMONTH=2;BYMONTHDAY=30", "DAILY;BYSETPOS=2", "DAILY;INTERVAL=7;BYDAY=FR", "WEEKLY;BYMONTH=2;BYMONTHDAY=30", "MONTHLY;BYMONTH=2;BYMONTHDAY=30", "YEARLY;BYMONTH=2;BYMONTHDAY=30"], t = performance.now();
  for (const r of never) expect(shown([{ ...series, rule: `FREQ=${r}` }], "2026-12-01", "2026-12-31")).toEqual([]);
  expect(performance.now() - t).toBeLessThan(3000); // about 15 s without the bound
  const all = (rule: string, start: string, last: string, from = "") => ruleDates(parseRule(rule)!, start, last, 1000, from).filter((d) => d >= from);
  for (const r of ["YEARLY", "YEARLY;INTERVAL=4", "DAILY;BYMONTH=2;BYMONTHDAY=29", "MONTHLY;BYMONTH=2;BYMONTHDAY=29"]) expect(all(`FREQ=${r}`, "2024-02-29", "2036-12-31")).toEqual(["2024-02-29", "2028-02-29", "2032-02-29", "2036-02-29"]);
  expect(all("FREQ=YEARLY", "2096-02-29", "2107-01-01")).toEqual(["2096-02-29", "2104-02-29"]); // 2100 has none
  expect(all("FREQ=YEARLY;INTERVAL=4", "1960-02-29", "2028-12-31", "2027-01-01")).toEqual(["2028-02-29"]);
  expect(all("FREQ=MONTHLY;BYDAY=5MO", "2026-12-01", "2027-06-30")).toEqual(["2027-03-29", "2027-05-31"]);
  expect(all("FREQ=MONTHLY;INTERVAL=12;BYDAY=5SA", "2027-02-01", "2050-12-31")).toEqual(["2048-02-29"]);
  expect(all("FREQ=DAILY;BYMONTH=2;BYMONTHDAY=29;COUNT=2", "2026-12-01", "2040-12-31")).toEqual(["2028-02-29", "2032-02-29"]);
});

const G = { id: "g", iCalUID: "s@x", summary: "Class", updated: "2026-12-10T00:00:00Z", start: { dateTime: "2026-12-07T10:00:00-05:00", timeZone: NY }, end: { dateTime: "2026-12-07T11:00:00-05:00" }, recurrence: ["RRULE:FREQ=WEEKLY"] };
const at = (hour: string, day: string) => ({ dateTime: `2026-12-${day}T${hour}:00:00-05:00` });
it("a showing Google moved goes back when Google puts it back, and one moved here goes when the series changes there", () => {
  const theirs = { id: "g_1", recurringEventId: "g", summary: "Class", originalStartTime: at("10", "21"), start: at("10", "22"), end: at("11", "22") };
  const one = mergeSync([], fromGoogle([G, theirs], NY), "google").events[0], mine = { ...one, ...moveOne(one, "2026-12-14", { date: "2026-12-15", time: "10:00", mins: 60 }), updated: one.updated };
  const next = (g: object) => mergeSync([mine], fromGoogle([{ ...G, updated: "2026-12-12T00:00:00Z", ...g }], NY), "google", "2026-12-11T00:00:00Z").events[0];
  expect(Object.keys(next({}).moved as object)).toEqual(["2026-12-14"]);
  expect(next({ recurrence: undefined }).moved).toBeUndefined();
  expect(next({ recurrence: ["RRULE:FREQ=DAILY"] }).moved).toBeUndefined();
  expect(next({ start: { ...at("12", "07"), timeZone: NY }, end: at("13", "07") }).moved).toBeUndefined();
  // a rule saved with an instant, as before 2.8.10, is still the same rule
  const until = { recurrence: ["RRULE:FREQ=WEEKLY;UNTIL=20270201T150000Z"] };
  expect(mergeSync([{ ...mine, rule: "FREQ=WEEKLY;UNTIL=20270201T150000Z" }], fromGoogle([{ ...G, ...until, updated: "2026-12-12T00:00:00Z" }], NY), "google", "2026-12-11T00:00:00Z").events[0].moved).toBeDefined();
});

const change = (more = "") => ics("METHOD:REQUEST", `UID:s@x|DTSTAMP:20261205T000000Z|RECURRENCE-ID;TZID=America/New_York:20261214T100000|DTSTART;TZID=America/New_York:20261215T120000|DTEND;TZID=America/New_York:20261215T123000|SUMMARY:Class${more}`);
it("a changed showing kept on its own goes into its series once that is here", () => {
  const alone = importIcs([], change(), NY).events, both = importIcs([...alone, series], change(), NY).events;
  expect(shown(both, "2026-12-14", "2026-12-15")).toEqual(["2026-12-15 12:00"]);
});
it("the same file again changes nothing, and an older one undoes nothing", () => {
  const once = importIcs([series], change(), NY), again = importIcs(once.events, change(), NY);
  expect(again.events[0]).toEqual(once.events[0]);
  expect(again.stats).toMatchObject({ added: 0, updated: 0 });
  const later = [{ ...once.events[0], ...moveOne(once.events[0], "2026-12-14", { date: "2026-12-16", time: "09:00", mins: 60 }) }];
  expect(importIcs(later, change(), NY).events).toEqual(later);
});
it("a changed showing is found by its moment, and brings its place and notes", () => {
  const asia = { ...series, tz: "Asia/Kolkata", date: "2026-12-08", time: "04:30" }; // 7 December 18:00 in New York
  const text = ics("METHOD:CANCEL", "UID:s@x|RECURRENCE-ID:20261214T230000Z|DTSTART:20261214T230000Z|SUMMARY:Class");
  expect(importIcs([asia], text, NY).events[0].except).toEqual(["2026-12-15"]);
  const [o] = occurrences(importIcs([{ ...series, place: "Room 1", notes: "Bring a pen" }], change("|LOCATION:Room 9"), NY).events, "2026-12-15", "2026-12-15", NY);
  expect(o).toMatchObject({ place: "Room 9", notes: "Bring a pen" });
  const back = readIcs(writeIcs([{ ...series, place: "Room 1", moved: { "2026-12-14": { date: "2026-12-15", time: "12:00", mins: 30, place: "Room 9" } } }]), NY)[0];
  expect(back).toMatchObject({ place: "Room 1", moved: { "2026-12-14": { place: "Room 9" } } });
});
it("every day of an event moved from far away is drawn", () => {
  const trip = { id: "t", date: "2026-12-01", end: "2026-12-04", time: "", rule: "FREQ=MONTHLY", moved: { "2027-02-01": { date: "2026-12-20", time: "" } } };
  expect(occurrences([trip], "2026-12-23", "2026-12-23").map((o) => o.part)).toEqual(["4/4"]);
});
it("Google is sent an end in the form it asks for: an instant with a time, a date without", () => {
  const sent = (e: object) => (toGoogle(e as never, NY).recurrence as string[])[0];
  expect(sent({ ...series, rule: "FREQ=WEEKLY;UNTIL=20261221" })).toBe("RRULE:FREQ=WEEKLY;UNTIL=20261221T150000Z");
  expect(sent({ id: "d", date: "2026-12-07", time: "", rule: "FREQ=WEEKLY;UNTIL=20261221" })).toBe("RRULE:FREQ=WEEKLY;UNTIL=20261221");
  const late = { ...G, start: { dateTime: "2026-12-07T19:00:00-08:00", timeZone: "America/Los_Angeles" }, end: { dateTime: "2026-12-07T20:00:00-08:00" }, recurrence: ["RRULE:FREQ=DAILY;UNTIL=20261210T030000Z"] };
  expect(sent(fromGoogle([late], NY)[0])).toBe(late.recurrence[0]);
});

it("changed showings are taken in whatever the series' own last edit, two in one file and one then called off too", () => {
  const one = (due: string, to: string, more = "", stamp = "20261205") => `UID:s@x|DTSTAMP:${stamp}T000000Z|RECURRENCE-ID;TZID=America/New_York:202612${due}T100000|DTSTART;TZID=America/New_York:202612${to}T120000|SUMMARY:Class${more}`;
  const edited = { ...series, updated: "2026-12-06T00:00:00Z" }, days = (...files: string[]) => shown(files.reduce((l, f) => importIcs(l, f, NY).events, [edited] as Record<string, unknown>[]), "2026-12-14", "2026-12-22");
  expect(days(ics("", one("14", "15"), one("21", "22")))).toEqual(["2026-12-15 12:00", "2026-12-22 12:00"]);
  expect(days(ics("", one("14", "15"), one("14", "16", "", "20261206")))).toEqual(["2026-12-16 12:00", "2026-12-21 10:00"]);
  const off = one("14", "14", "|STATUS:CANCELLED");
  for (const files of [[ics("", off)], [ics("", one("14", "15"), off)], [ics("", one("14", "15")), ics("", off)]]) expect(days(...files)).toEqual(["2026-12-21 10:00"]);
});
it("an older statement read after a newer one keeps its last days", () => {
  const line = (id: string, day: string) => `<STMTTRN><DTPOSTED>${day}<TRNAMT>-4.50<FITID>${id}<NAME>BLUE CUP</STMTTRN>`;
  expect(markDupes(parseOfx(line("1", "20261129") + line("2", "20261130")), parseOfx(line("3", "20261201"))).map((r) => r.dup)).toEqual([false, false]);
});
it("a series of the phone keeps a showing moved here when it is renamed, though its first day in the list slides", () => {
  const mine = { ...series, tz: "", src: "device", moved: { "2026-12-21": { date: "2026-12-22", time: "10:00", mins: 60 } } };
  const next = mergeSync([mine], [{ ...series, tz: "", title: "New name", date: "2026-12-14", updated: "2026-12-10T00:00:00Z" }], "device", "2026-12-09T00:00:00Z", "", true).events[0];
  expect(next).toMatchObject({ title: "New name", moved: mine.moved });
});
