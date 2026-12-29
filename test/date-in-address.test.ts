// A date a text shows is written in words; one that is part of an address, a file name or a number stays as it is (ADR 0201).
import { expect, it } from "vitest";
import { prettyDates, when } from "@utopia/core/when";

const now = new Date(2026, 11, 10);
it.each(["https://site.test/2026-12-14/post", "see https://site.test/a?day=2026-12-14&x=1", "INV-2026-12-14", "INV2-2026-12-14", "report.2026-12-14", "notes/2026-12-14"])("%s", (text) => expect(prettyDates(text, "en", now)).toBe(text));
it("others are written as before", () => {
  expect(prettyDates("due 2026-12-20", "en", now)).toBe("due Sun, Dec 20");
  expect(prettyDates("(2026-12-11) https://site.test/2026-12-14 then 2026-12-20", "en", now)).toBe("(Tomorrow) https://site.test/2026-12-14 then Sun, Dec 20");
  expect(prettyDates("2026-12-20/2026-12-21, 2026-12-20 - 2026-12-21", "en", now)).toBe("Sun, Dec 20/Mon, Dec 21, Sun, Dec 20 - Mon, Dec 21");
});
/** A moment as apps store it, and what the clock here says of it. */
it("a stored moment is this device's day and time, whole", () => {
  const at = new Date(2026, 11, 28, 14, 20, 0, 447), iso = at.toISOString(), day = new Date(2026, 11, 28, 18), said = "Today, 2:20 PM";
  const [y, mo, d, h, mi] = [at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate(), at.getUTCHours(), at.getUTCMinutes()], east = new Date(Date.UTC(y, mo, d, h + 5, mi + 30)).toISOString().slice(0, 19); // the same moment as a clock in India has it
  for (const t of [iso, `${iso.slice(0, 19)}Z`, `${iso.slice(0, 16)}Z`, `${east}+05:30`]) expect([t, prettyDates(`Done ${t}.`, "en-US", day), when(t, "en-US", day)]).toEqual([t, `Done ${said}.`, said]);
  expect(prettyDates("2026-12-28T14:20:00.447", "en-US", day)).toBe(said); // no zone: the hour as it is written
});
it("hours from and to, and a time that can't be, stay as they were", () => {
  expect(prettyDates("2026-12-20 15:00-16:00", "en", now)).toBe("Sun, Dec 20 15:00-16:00");
  expect(when("2026-12-20T99:00Z", "en", now)).toBe(when("2026-12-20T99:00", "en", now));
});
