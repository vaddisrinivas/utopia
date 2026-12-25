// @no-shell
// A calendar that sends one uid more than once (moved showings without their series) keeps every one, round after round.
import { beforeAll, expect, it } from "vitest";
import { loadIcal } from "@utopia/blocks/ical";
import { importIcs, mergeSync } from "@utopia/blocks/calendar";

beforeAll(async () => { await loadIcal(); }); // the app loads it before an import runs; this file does without the shell's preload
const two = [{ uid: "s@x", rid: "2026-12-01", title: "Yoga", date: "2026-12-02", time: "10:00" }, { uid: "s@x", rid: "2026-12-08", title: "Yoga", date: "2026-12-09", time: "10:00" }];
const dates = (l: { date?: unknown }[]) => l.map((e) => e.date).sort();

it("keeps both on the first round, the next round and after one moves", () => {
  const first = mergeSync([], two, "ics", "", "", true);
  expect(dates(first.events)).toEqual(["2026-12-02", "2026-12-09"]);
  const later = two.map((e) => ({ ...e, updated: "2026-12-20T00:00:00Z" }));
  const again = mergeSync(first.events, later, "ics", "", "", true);
  expect(dates(again.events)).toEqual(["2026-12-02", "2026-12-09"]);
  const moved = [later[0], { ...later[1], date: "2026-12-10", updated: "2026-12-21T00:00:00Z" }];
  expect(dates(mergeSync(again.events, moved, "ics", "", "", true).events)).toEqual(["2026-12-02", "2026-12-10"]);
});

it("keeps both from a file imported twice", () => {
  const ev = (rid: string, start: string) => `BEGIN:VEVENT\nUID:s@x\nRECURRENCE-ID:${rid}\nSUMMARY:Yoga\nDTSTART:${start}\nEND:VEVENT\n`;
  const file = `BEGIN:VCALENDAR\nVERSION:2.0\n${ev("20261201T100000", "20261202T100000")}${ev("20261208T100000", "20261209T100000")}END:VCALENDAR`;
  const once = importIcs([], file, "UTC");
  expect(dates(once.events)).toEqual(["2026-12-02", "2026-12-09"]);
  expect(dates(importIcs(once.events, file, "UTC").events)).toEqual(["2026-12-02", "2026-12-09"]);
});
