// @no-shell
// One entry a calendar file gets wrong must not lose the rest; the person is told which were left out.
import { beforeAll, expect, it } from "vitest";
import { icsSkipped, importIcs, readIcs } from "@utopia/blocks/calendar";
import { loadIcal } from "@utopia/blocks/ical";

beforeAll(async () => { await loadIcal(); }); // the app loads it before an import; this file does without the shell's preload

const ev = (uid: string, title: string, start: string) => `BEGIN:VEVENT\nUID:${uid}\nSUMMARY:${title}\nDTSTART:${start}\nEND:VEVENT\n`;
const file = `BEGIN:VCALENDAR\nVERSION:2.0\n${ev("a", "Dentist", "20261224T100000")}${ev("b", "Broken", "20261399T100000")}${ev("c", "Party", "20261231T180000")}END:VCALENDAR`;

it("reads the good entries and names the bad one with why", () => {
  expect(readIcs(file, "UTC").map((e) => e.title)).toEqual(["Dentist", "Party"]);
  expect(icsSkipped(file)).toEqual([{ title: "Broken", why: expect.stringMatching(/\S/) }]);
  expect(importIcs([], file, "UTC").stats).toMatchObject({ added: 2, skipped: [{ title: "Broken" }] });
});
