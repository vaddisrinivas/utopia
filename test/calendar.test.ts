// @no-shell
// Calendar math (packages/blocks/calendar.ts): repeat rules, time zones, the time grid's columns, .ics, Google's shape and the sync merge.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { describeRule, freeSlots, fromGoogle, instant, layoutDay, makeRule, mergeSync, moveOne, notifyRepeat, occurrences, readIcs, ruleDates, parseRule, skipOne, toGoogle, wall, writeIcs, addLink } from "@utopia/blocks/calendar";
import { utopiaFunctions as U } from "@utopia/runtime/functions";
import { loadIcal } from "@utopia/blocks/ical";
import { callConnector, type Connector } from "@utopia/runtime/connector";

const zone = process.env.TZ;
beforeAll(() => { process.env.TZ = "America/New_York"; });
beforeAll(async () => { await loadIcal(); }); // the app loads it before an action or an import runs; this file does without the shell's preload
afterAll(() => { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; });
const dates = (rule: string, start: string, last: string) => ruleDates(parseRule(rule)!, start, last);

describe("RRULE expansion", () => {
  it("an old series starts near the window, not at its first date, and lands on the same days", () => {
    const old = (rule: string) => occurrences([{ id: "o", date: "2012-02-29", time: "08:00", rule }], "2026-12-01", "2026-12-31").map((o) => o.date);
    expect(old("FREQ=DAILY;INTERVAL=3")).toEqual(ruleDates(parseRule("FREQ=DAILY;INTERVAL=3")!, "2012-02-29", "2026-12-31", 5000).filter((d) => d >= "2026-12-01")); // past the 1000-date cap that used to hide it
    expect(old("FREQ=MONTHLY;BYDAY=-1TH")).toEqual(["2026-12-31"]);
    expect(old("FREQ=MONTHLY;BYMONTHDAY=-1")).toEqual(["2026-12-31"]);
    expect(occurrences([{ id: "y", date: "2012-02-29", rule: "FREQ=YEARLY" }], "2028-01-01", "2028-12-31").map((o) => o.date)).toEqual(["2028-02-29"]);
    expect(old("FREQ=WEEKLY;COUNT=3")).toEqual([]); // a COUNT is counted from the start
  });
  it("daily and weekly with interval, count and until", () => {
    expect(dates("FREQ=DAILY;INTERVAL=2;COUNT=4", "2026-12-30", "2027-12-31")).toEqual(["2026-12-30", "2027-01-01", "2027-01-03", "2027-01-05"]);
    expect(dates("FREQ=WEEKLY;BYDAY=MO,WE,FR;UNTIL=20261216T000000Z", "2026-12-09", "2027-12-31")).toEqual(["2026-12-09", "2026-12-11", "2026-12-14", "2026-12-16"]);
    expect(dates("FREQ=WEEKLY;INTERVAL=2;BYDAY=TU", "2026-12-08", "2027-01-10")).toEqual(["2026-12-08", "2026-12-22", "2027-01-05"]);
  });
  it("monthly by nth weekday, last weekday, month day and set position", () => {
    expect(dates("FREQ=MONTHLY;BYDAY=2TU;COUNT=3", "2026-12-08", "2027-12-31")).toEqual(["2026-12-08", "2027-01-12", "2027-02-09"]);
    expect(dates("FREQ=MONTHLY;BYDAY=-1FR;COUNT=2", "2026-12-25", "2027-12-31")).toEqual(["2026-12-25", "2027-01-29"]);
    expect(dates("FREQ=MONTHLY;BYMONTHDAY=-1;COUNT=3", "2027-01-31", "2027-12-31")).toEqual(["2027-01-31", "2027-02-28", "2027-03-31"]);
    expect(dates("FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1;COUNT=2", "2026-12-31", "2027-12-31")).toEqual(["2026-12-31", "2027-01-29"]);
  });
  it("the 31st skips short months; yearly on a leap day skips other years", () => {
    expect(dates("FREQ=MONTHLY;COUNT=3", "2027-01-31", "2027-12-31")).toEqual(["2027-01-31", "2027-03-31", "2027-05-31"]);
    expect(dates("FREQ=YEARLY;COUNT=2", "2028-02-29", "2040-01-01")).toEqual(["2028-02-29", "2032-02-29"]);
    expect(dates("FREQ=YEARLY;BYMONTH=11;BYDAY=4TH;COUNT=2", "2026-11-26", "2030-01-01")).toEqual(["2026-11-26", "2027-11-25"]);
  });
  it("old repeat words, skipped and moved dates, multi-day events", () => {
    const ev = { id: "y", title: "Yoga", date: "2026-12-01", time: "18:30", mins: 60, repeat: "week", except: ["2026-12-08"], moved: { "2026-12-15": { date: "2026-12-16", time: "07:00", mins: 45 } } };
    const o = occurrences([ev], "2026-12-01", "2026-12-23");
    expect(o.map((x) => `${x.date} ${x.time} ${x.mins}`)).toEqual(["2026-12-01 18:30 60", "2026-12-16 07:00 45", "2026-12-22 18:30 60"]);
    expect(o[1]).toMatchObject({ key: "y@2026-12-15", occ: "2026-12-15", repeats: true });
    const trip = occurrences([{ id: "t", title: "Trip", date: "2026-12-30", end: "2027-01-01", time: "" }], "2026-12-01", "2027-01-31");
    expect(trip.map((x) => [x.date, x.part])).toEqual([["2026-12-30", "1/3"], ["2026-12-31", "2/3"], ["2027-01-01", "3/3"]]);
  });
  it("reads as words, from a form, and as a reminder's own repeat where it can", () => {
    expect(describeRule({ rule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;COUNT=10" })).toBe("Every 2 weeks, on Mon, Wed, 10 times");
    expect(makeRule({ freq: "month", nth: -1 }, "2026-12-25")).toBe("FREQ=MONTHLY;BYDAY=-1FR");
    expect(makeRule({ freq: "week", every: 2, days: ["mon", "thu"], until: "2027-03-01" })).toBe("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH;UNTIL=20270301");
    expect(notifyRepeat({ repeat: "week" })).toBe("week");
    expect(notifyRepeat({ rule: "FREQ=WEEKLY;BYDAY=MO,TH" })).toEqual(["mon", "thu"]);
    expect(notifyRepeat({ rule: "FREQ=DAILY;INTERVAL=3" })).toBe("");
  });
  it("is a function apps call", () => {
    const o = U.occurrences.run({ list: [{ id: "a", date: "2026-12-10", time: "09:00", rule: "FREQ=DAILY;COUNT=3" }], from: "2026-12-11", to: "2026-12-31" }, undefined as never) as { date: string }[];
    expect(o.map((x) => x.date)).toEqual(["2026-12-11", "2026-12-12"]);
  });
});

describe("time zones", () => {
  it("wall time in a zone round-trips through an instant, across a change of offset", () => {
    const t = instant("2026-03-08", "03:30", "America/New_York"); // the hour after the spring change
    expect(new Date(t).toISOString()).toBe("2026-03-08T07:30:00.000Z");
    expect(wall(instant("2026-12-10", "09:00", "Asia/Kolkata"), "Europe/London")).toEqual({ date: "2026-12-10", time: "03:30" });
  });
  it("shows an event kept in another zone at its time here, and moving it here keeps its own zone's time", () => {
    const ev = { id: "c", title: "Call", date: "2026-12-10", time: "09:00", mins: 30, tz: "Asia/Kolkata" };
    expect(occurrences([ev], "2026-12-09", "2026-12-10").map((o) => `${o.date} ${o.time}`)).toEqual(["2026-12-09 22:30"]);
    expect(moveOne(ev, "2026-12-10", { date: "2026-12-09", time: "23:30" })).toMatchObject({ date: "2026-12-10", time: "10:00" });
  });
});

describe("time grid layout", () => {
  it("puts overlapping blocks side by side and lone ones full width", () => {
    const p = layoutDay([
      { id: "a", time: "09:00", mins: 60 }, { id: "b", time: "09:30", mins: 60 }, { id: "c", time: "10:00", mins: 30 }, { id: "d", time: "12:00", mins: 30 }, { id: "x", time: "" },
    ]);
    const by = Object.fromEntries(p.map((b) => [b.item.id, [b.start, b.end, b.col, b.cols]]));
    expect(by).toEqual({ a: [540, 600, 0, 2], b: [570, 630, 1, 2], c: [600, 630, 0, 2], d: [720, 750, 0, 1] });
  });
  it("finds free time around busy blocks", () => {
    expect(freeSlots([{ id: "a", date: "2026-12-10", time: "10:00", mins: 60 }, { id: "b", date: "2026-12-10", time: "13:00", mins: 120 }], "2026-12-10", 45)).toEqual([
      { time: "09:00", until: "10:00", mins: 60 }, { time: "11:00", until: "13:00", mins: 120 }, { time: "15:00", until: "17:00", mins: 120 },
    ]);
  });
  it("moves one showing of a repeat, all of them, or skips one", () => {
    const ev = { id: "w", date: "2026-12-07", time: "10:00", mins: 60, rule: "FREQ=WEEKLY" };
    expect(moveOne(ev, "2026-12-14", { date: "2026-12-15", time: "11:00", mins: 30 })).toMatchObject({ moved: { "2026-12-14": { date: "2026-12-15", time: "11:00", mins: 30 } } });
    expect(moveOne(ev, "2026-12-14", { date: "2026-12-15", time: "11:00" }, true)).toMatchObject({ date: "2026-12-08", time: "11:00" });
    expect(skipOne(ev, "2026-12-14")).toMatchObject({ except: ["2026-12-14"] });
    expect(skipOne(ev, "2026-12-21", true)).toMatchObject({ rule: "FREQ=WEEKLY;UNTIL=20261220" });
  });
});

describe(".ics", () => {
  const ev = { id: "e1", title: "Board, Q4; review", date: "2026-12-14", time: "15:00", mins: 90, tz: "Europe/Paris", place: "Room 4", notes: "Line 1\nLine 2", rule: "FREQ=WEEKLY;COUNT=3", except: ["2026-12-21"], moved: { "2026-12-28": { date: "2026-12-29", time: "16:00", mins: 60 } }, lead: "900", guests: [{ email: "guest@example.com", name: "Guest", status: "" }], organizer: "me@example.com" };
  it("writes and reads back the same event, series changes included", () => {
    const text = writeIcs([ev], { method: "REQUEST" });
    expect(text).toContain("DTSTART;TZID=Europe/Paris:20261214T150000");
    expect(text).toContain("SUMMARY:Board\\, Q4\\; review");
    expect(text).toContain("RECURRENCE-ID;TZID=Europe/Paris:20261228T150000");
    const [back] = readIcs(text, "Europe/Paris");
    expect(back).toMatchObject({ uid: "e1@utopia", title: ev.title, date: ev.date, time: ev.time, mins: 90, tz: "Europe/Paris", place: "Room 4", notes: ev.notes, rule: "FREQ=WEEKLY;COUNT=3", except: ["2026-12-21"], lead: "900", method: "REQUEST", organizer: "me@example.com" });
    expect(back.moved).toEqual({ "2026-12-28": { date: "2026-12-29", time: "16:00", mins: 60 } });
    expect((back.guests as unknown[])[0]).toMatchObject({ email: "guest@example.com", name: "Guest" });
  });
  it("reads all-day multi-day events, UTC times, folded lines and a reply's answer", () => {
    const text = "BEGIN:VCALENDAR\r\nMETHOD:REPLY\r\nBEGIN:VEVENT\r\nUID:x1\r\nDTSTART;VALUE=DATE:20261224\r\nDTEND;VALUE=DATE:20261227\r\nSUMMARY:Holi\r\n day trip\r\nATTENDEE;PARTSTAT=ACCEPTED;CN=Sam:mailto:sam@example.com\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:x2\r\nDTSTART:20261210T140000Z\r\nDURATION:PT45M\r\nSUMMARY:Call\r\nEND:VEVENT\r\nEND:VCALENDAR";
    const [a, b] = readIcs(text, "America/New_York");
    expect(a).toMatchObject({ title: "Holiday trip", date: "2026-12-24", end: "2026-12-26", time: "", method: "REPLY", guests: [{ email: "sam@example.com", name: "Sam", status: "yes" }] });
    expect(b).toMatchObject({ date: "2026-12-10", time: "09:00", mins: 45, tz: "America/New_York" });
  });
  it("reads nothing from empty or broken text, and a bare VEVENT", () => {
    for (const t of [undefined, "", "garbage", "BEGIN:VCALENDAR\r\nEND:VCALENDAR"]) expect(readIcs(t, "UTC")).toEqual([]);
    expect(readIcs("BEGIN:VEVENT\r\nSUMMARY:Lone\r\nDTSTART;VALUE=DATE:20261224\r\nEND:VEVENT", "UTC")).toMatchObject([{ title: "Lone", date: "2026-12-24" }]);
  });
  it("answers an invite", () => {
    expect(writeIcs([ev], { method: "REPLY", me: "guest@example.com", status: "yes" })).toContain("ATTENDEE;PARTSTAT=ACCEPTED:mailto:guest@example.com");
  });
});

describe("Google Calendar and the sync merge", () => {
  const g = [
    { id: "g1", iCalUID: "u1@example.com", summary: "Standup", updated: "2026-12-09T10:00:00Z", start: { dateTime: "2026-12-07T09:00:00-05:00", timeZone: "America/New_York" }, end: { dateTime: "2026-12-07T09:15:00-05:00" }, recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=MO"], reminders: { overrides: [{ minutes: 10 }] } },
    { id: "g1_x", recurringEventId: "g1", status: "cancelled", originalStartTime: { dateTime: "2026-12-14T09:00:00-05:00", timeZone: "America/New_York" } },
    { id: "g1_y", recurringEventId: "g1", summary: "Standup", start: { dateTime: "2026-12-22T10:00:00-05:00" }, end: { dateTime: "2026-12-22T10:30:00-05:00" }, originalStartTime: { dateTime: "2026-12-21T09:00:00-05:00" } },
    { id: "g2", iCalUID: "u2@example.com", summary: "Holiday", updated: "2026-12-01T00:00:00Z", start: { date: "2026-12-24" }, end: { date: "2026-12-26" } },
  ];
  it("folds Google's changed showings into the series and goes back out by iCalUID", () => {
    const [s, h] = fromGoogle(g, "America/New_York");
    expect(s).toMatchObject({ gid: "g1", uid: "u1@example.com", src: "google", date: "2026-12-07", time: "09:00", mins: 15, rule: "FREQ=WEEKLY;BYDAY=MO", except: ["2026-12-14"], lead: "600" });
    expect(s.moved).toEqual({ "2026-12-21": { date: "2026-12-22", time: "10:00", mins: 30 } });
    expect(h).toMatchObject({ date: "2026-12-24", end: "2026-12-25", time: "" });
    expect(toGoogle(s, "America/New_York")).toMatchObject({ iCalUID: "u1@example.com", start: { dateTime: "2026-12-07T09:00:00", timeZone: "America/New_York" }, end: { dateTime: "2026-12-07T09:15:00" }, recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=MO", "EXDATE;TZID=America/New_York:20261214T090000"], reminders: { overrides: [{ minutes: 10 }] } });
    expect(toGoogle(h)).toMatchObject({ start: { date: "2026-12-24" }, end: { date: "2026-12-26" } });
  });
  it("merges two ways: newer wins, local edits are sent, remote deletions drop untouched copies", () => {
    const since = "2026-12-05T00:00:00Z";
    const local = [
      { id: "a", uid: "u1@example.com", src: "google", title: "Old standup", updated: "2026-12-01T00:00:00Z", kind: "Work" }, // remote newer → take theirs, keep kind
      { id: "b", uid: "u2@example.com", src: "google", title: "Holiday!", updated: "2026-12-08T00:00:00Z", date: "2026-12-24" }, // changed here after the last round → keep, send
      { id: "c", uid: "u3@example.com", src: "google", title: "Gone there", updated: "2026-12-01T00:00:00Z", date: "2026-12-20" }, // gone remotely, untouched → drop
      { id: "d", title: "New here", updated: "2026-12-09T00:00:00Z", date: "2026-12-11" }, // new here → keep, send
    ];
    const remote = fromGoogle(g, "America/New_York");
    const { events, push, stats } = mergeSync(local, remote, "google", since, "2026-12-01");
    expect(events.map((e) => [e.id, e.title])).toEqual([["a", "Standup"], ["b", "Holiday!"], ["d", "New here"]]);
    expect(events[0]).toMatchObject({ kind: "Work", rule: "FREQ=WEEKLY;BYDAY=MO" });
    expect(push.map((e) => e.id)).toEqual(["b", "d"]);
    expect(stats).toEqual({ added: 0, updated: 1, removed: 1, sent: 2 });
    // the next round with nothing changed anywhere: nothing to send, nothing added
    expect(events.find((e) => e.id === "d")).toMatchObject({ src: "google", uid: "d@utopia" }); // sent: it lives there now too
    const after = [...remote, ...push.map((e) => ({ ...e, gid: `g-${String(e.id)}`, updated: "2026-12-10T00:00:00Z" }))];
    const again = mergeSync(events, after, "google", "2026-12-10T00:00:01Z", "2026-12-01");
    expect(again.stats).toEqual({ added: 0, updated: 0, removed: 0, sent: 0 });
    expect(again.events).toHaveLength(3);
  });
  it("makes a share link that adds the event to anyone's Google Calendar", () => {
    expect(addLink({ title: "Lunch", date: "2026-12-11", time: "12:30", mins: 90 })).toBe("https://calendar.google.com/calendar/render?action=TEMPLATE&text=Lunch&dates=20261211T123000%2F20261211T140000");
  });
});

describe("a connector op with a text body (CalDAV)", () => {
  it("sends .ics as it is, with its own content type", async () => {
    const { callConnector, connectorProblems } = await import("@utopia/runtime/connector");
    const dav = { id: "caldav", name: "CalDAV", base: "ask", auth: { type: "basic" as const }, ops: { put: { method: "PUT" as const, path: "/{file}", body: "{ics}", type: "text/calendar" } } };
    expect(connectorProblems(dav)).toEqual([]);
    expect(connectorProblems({ ...dav, ops: { put: { ...dav.ops.put, type: "calendar" } } })).toEqual(["connector caldav.put: type must be a content type like text/calendar"]);
    let sent: RequestInit | undefined, at = "";
    const f = (async (u: string, init: RequestInit) => ((at = u), (sent = init), new Response("", { status: 201 }))) as unknown as typeof fetch;
    await callConnector(dav, "put", { file: "a@utopia.ics", ics: "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n" }, { token: "pw", user: "me", base: "https://dav.example.com/cal/me" }, f);
    expect(at).toBe("https://dav.example.com/cal/me/a%40utopia.ics");
    expect(sent?.body).toBe("BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n");
    expect((sent?.headers as Record<string, string>)["content-type"]).toBe("text/calendar");
  });
});

describe("forms, guests and .ics imports", () => {
  it("turns a rule into the form and back, keeping one it can't show", async () => {
    const { ruleForm } = await import("@utopia/blocks/calendar");
    expect(ruleForm({ date: "2026-12-25", rule: "FREQ=MONTHLY;BYDAY=-1FR;COUNT=6" })).toMatchObject({ repeat: ["month"], nth: ["-1"], count: "6", raw: "" });
    expect(ruleForm({ date: "2026-12-07", rule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH" })).toMatchObject({ repeat: ["week"], every: 2, days: ["mon", "thu"], raw: "" });
    expect(ruleForm({ date: "2026-12-31", rule: "FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1" }).raw).toBe("FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1");
  });
  it("reads typed guests and keeps their answers", async () => {
    const { guestList } = await import("@utopia/blocks/calendar");
    expect(guestList("Sam <sam@example.com>, kim@example.com; nope", [{ email: "kim@example.com", status: "yes" }])).toEqual([
      { email: "sam@example.com", name: "Sam", status: "" }, { email: "kim@example.com", name: "", status: "yes" },
    ]);
  });
  it("takes in an invite, then a reply onto its guests, then its cancellation", async () => {
    const { importIcs } = await import("@utopia/blocks/calendar");
    const mine = { id: "m", title: "Mine", date: "2026-12-12", time: "10:00", guests: [{ email: "sam@example.com", name: "Sam", status: "" }], uid: "mine@utopia" };
    const invite = writeIcs([{ id: "p", uid: "party@x", title: "Party", date: "2026-12-19", time: "19:00", mins: 180 }], { method: "REQUEST", organizer: "host@example.com" });
    let r = importIcs([mine], invite, "America/New_York");
    expect(r.events.find((e) => e.uid === "party@x")).toMatchObject({ title: "Party", invite: true, rsvp: "", organizer: "host@example.com" });
    r = importIcs(r.events, writeIcs([mine], { method: "REPLY", me: "sam@example.com", status: "no" }), "America/New_York");
    expect(r.stats.answers).toBe(1);
    expect(r.events.find((e) => e.id === "m")!.guests).toEqual([{ email: "sam@example.com", name: "Sam", status: "no" }]);
    r = importIcs(r.events, writeIcs([{ uid: "party@x", title: "Party", date: "2026-12-19", time: "19:00" }], { method: "CANCEL" }), "America/New_York");
    expect(r.events.map((e) => e.id)).toEqual(["m"]);
  });
  it("maps other date and time field names (Day Blocks: day, start)", () => {
    const o = U.occurrences.run({ list: [{ id: "b", day: "2026-12-07", start: "11:30", mins: 30, repeat: "day" }], from: "2026-12-08", to: "2026-12-08", dateKey: "day", timeKey: "start" }, undefined as never) as Record<string, unknown>[];
    expect(o).toMatchObject([{ id: "b", day: "2026-12-08", start: "11:30", occ: "2026-12-08" }]);
    expect(U.moveOne.run({ item: { id: "b", day: "2026-12-07", start: "11:30", mins: 30 }, to: { date: "2026-12-07", time: "13:00", mins: 30 }, dateKey: "day", timeKey: "start" }, undefined as never)).toMatchObject({ day: "2026-12-07", start: "13:00", mins: 30 });
  });
});

describe("a read-only source (phone calendar, feed, file)", () => {
  it("brings changes in but never claims, sends or drops your own events", () => {
    const mine = { id: "m", title: "Mine", date: "2026-12-12", updated: "2026-12-09T00:00:00Z" };
    const phone = [{ uid: "device-1", title: "Dentist", date: "2026-12-15", time: "10:00", updated: "2026-12-01T00:00:00Z" }];
    const one = mergeSync([mine], phone, "device", "", "", true);
    expect(one.push).toEqual([]);
    expect(one.events.find((e) => e.id === "m")).toEqual(mine);
    const two = mergeSync(one.events, [], "device", "2026-12-10T00:00:00Z", "2026-12-01", true);
    expect(two.events.map((e) => e.title)).toEqual(["Mine"]); // the dentist left the phone calendar; yours stays
  });
});

describe("what a sync may change or remove", () => {
  it("sends each guest's answer back to Google", () => {
    const guests = ["accepted", "tentative", "declined", "needsAction"].map((responseStatus, i) => ({ email: `g${i}@example.com`, responseStatus }));
    const back = toGoogle(fromGoogle([{ id: "g1", summary: "Meet", start: { date: "2026-12-20" }, end: { date: "2026-12-21" }, attendees: guests }])[0]);
    expect((back.attendees as { responseStatus: string }[]).map((g) => g.responseStatus)).toEqual(guests.map((g) => g.responseStatus));
  });
  const synced = (e: object) => ({ time: "09:00", src: "device", updated: "2026-01-01T00:00:00Z", ...e });
  const left = (local: object[], remote: object[]) => mergeSync(local, remote, "device", "2026-12-10T00:00:00Z", "2026-12-01", true).events.map((e) => e.id);
  it("keeps a series that ended before the window, and removes one still running that the source dropped", () => {
    expect(left([synced({ id: "old", date: "2026-09-07", rule: "FREQ=WEEKLY;UNTIL=20261019" }), synced({ id: "counted", date: "2026-09-07", rule: "FREQ=WEEKLY;COUNT=3" }), synced({ id: "on", date: "2026-09-07", rule: "FREQ=WEEKLY" })], [])).toEqual(["old", "counted"]);
  });
  it("a full list from the phone removes nothing from its last day on", () => {
    const remote = Array.from({ length: 500 }, (_, i) => synced({ id: `r${i}`, uid: `u${i}`, date: "2026-12-20" }));
    const local = [synced({ id: "gone", date: "2026-12-05" }), synced({ id: "past-the-cut", date: "2027-06-01" }), synced({ id: "later-series", date: "2027-03-01", rule: "FREQ=WEEKLY" })];
    expect(left(local, remote).slice(0, 2)).toEqual(["past-the-cut", "later-series"]);
    expect(left(local, remote)).toHaveLength(502);
  });
});

describe("nothing is read as deleted because it wasn't read", () => {
  const ics = "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:a\r\nDTSTART:20261214T150000Z\r\nSUMMARY:A\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
  it("before the .ics reader has loaded, reading says so instead of answering no events; an app that reads .ics waits for it", async () => {
    vi.resetModules();
    const cal = await import("@utopia/blocks/calendar");
    expect(() => cal.readIcs(ics)).toThrow("loading");
    vi.resetModules();
    const cold = await import("@utopia/blocks/calendar"), types = await import("@utopia/runtime/typefns");
    await types.loadTypes({ actions: { sync: [{ set: "/e", to: { "@call": "readIcs", args: {} } }] } });
    expect(cold.readIcs(ics)).toHaveLength(1);
  });
  const list = (max: number) => ({ id: "g", name: "G", base: "https://g.test", auth: { type: "none" }, ops: { list: { path: "/e", pick: "items", page: { type: "cursor", next: "nextPageToken", param: "pageToken", max, all: true } } } }) as unknown as Connector;
  const pages = (async (u: RequestInfo | URL) => { const n = Number(new URL(String(u)).searchParams.get("pageToken") ?? 1); return Response.json({ items: [n], ...(n < 3 ? { nextPageToken: String(n + 1) } : {}) }); }) as typeof fetch;
  it("a list is read to its last page, and one that would be cut fails", async () => {
    expect(await callConnector(list(3), "list", {}, {}, pages)).toEqual([1, 2, 3]);
    await expect(callConnector(list(2), "list", {}, {}, pages)).rejects.toThrow("nothing was changed");
  });
});

describe("calendar chips and the printed agenda", () => {
  const rows = [{ id: "a", kind: "Work" }, { id: "b", kind: "Family" }, { id: "c", kind: "Health" }];
  it("pickIn keeps rows whose field is ticked; none ticked keeps all", () => {
    expect((U.pickIn.run({ list: rows, field: "kind", values: ["Work", "Health"] }, undefined as never) as { id: string }[]).map((r) => r.id)).toEqual(["a", "c"]);
    expect(U.pickIn.run({ list: rows, field: "kind", values: [] }, undefined as never)).toEqual(rows);
  });
  it("agendaText groups showings by day", () => {
    const t = U.agendaText.run({ list: [{ date: "2026-12-14", time: "09:00", mins: 30, title: "Standup" }, { date: "2026-12-14", time: "", title: "Holiday", place: "Home" }, { date: "2026-12-15", time: "13:00", title: "Lunch" }] }, undefined as never) as string;
    expect(t).toMatch(/Monday.*\n\n- 09:00–09:30 Standup\n- All day Holiday · Home\n\n\*\*.*Tuesday.*\n\n- 13:00–14:00 Lunch$/s);
  });
});

describe("a repeated RRULE part", () => {
  it("is invalid, not read as the last one", () => {
    expect(parseRule("FREQ=DAILY;FREQ=WEEKLY")).toBeNull();
    expect(parseRule("FREQ=WEEKLY;BYDAY=MO;BYDAY=TU")).toBeNull();
    expect(parseRule("RRULE:FREQ=WEEKLY;BYDAY=MO,TU")).toMatchObject({ freq: "WEEKLY" });
  });
});
describe("times other calendars write or read", () => {
  const daily = { id: "a", title: "x", date: "2026-12-07", time: "20:00", mins: 60, rule: "FREQ=WEEKLY;UNTIL=20261221" };
  it("the last day of a repeat keeps its evening showing: an instant with a zone, a clock time without", () => {
    expect(writeIcs([{ ...daily, tz: "America/New_York" }])).toContain("UNTIL=20261222T010000Z");
    expect(writeIcs([daily])).toMatch(/UNTIL=20261221T200000\r/);
    expect(writeIcs([{ ...daily, time: "" }])).toMatch(/UNTIL=20261221\r/);
    for (const tz of ["", "America/New_York", "Asia/Kolkata"]) { const [back] = readIcs(writeIcs([{ ...daily, tz }]), "America/New_York"); expect(occurrences([back], "2026-12-01", "2027-01-31", tz || undefined).map((o) => o.date)).toEqual(["2026-12-07", "2026-12-14", "2026-12-21"]); }
    expect(new URL(addLink({ ...daily, tz: "America/New_York" })).searchParams.get("recur")).toBe("RRULE:FREQ=WEEKLY;UNTIL=20261222T010000Z");
  });
  it("a day left out, written as an instant, is the day in the event's own zone", () => {
    const ics = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:u\r\nDTSTART;TZID=America/New_York:20261221T200000\r\nRRULE:FREQ=WEEKLY\r\nEXDATE:20261229T010000Z\r\nEND:VEVENT\r\nEND:VCALENDAR";
    expect(readIcs(ics, "Asia/Tokyo")[0].except).toEqual(["2026-12-28"]);
    expect(fromGoogle([{ id: "g", start: { dateTime: "2026-12-21T20:00:00-05:00", timeZone: "America/New_York" }, end: { dateTime: "2026-12-21T21:00:00-05:00" }, recurrence: ["RRULE:FREQ=WEEKLY", "EXDATE:20261229T010000Z"] }], "Asia/Tokyo")[0].except).toEqual(["2026-12-28"]);
  });
  it("a reminder can't carry a repeat on a day some months or years lack", () => {
    expect([notifyRepeat({ date: "2026-01-31", repeat: "month" }), notifyRepeat({ date: "2028-02-29", repeat: "year" }), notifyRepeat({ date: "2026-01-28", repeat: "month" }), notifyRepeat({ date: "2026-01-31", repeat: "year" })]).toEqual(["", "", "month", "year"]);
  });
});
