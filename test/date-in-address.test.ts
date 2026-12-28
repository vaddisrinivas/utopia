// A date a text shows is written in words; one that is part of an address, a file name or a number stays as it is (ADR 0201).
import { expect, it } from "vitest";
import { prettyDates } from "@utopia/core/when";

const now = new Date(2026, 11, 10);
it.each(["https://site.test/2026-12-14/post", "see https://site.test/a?day=2026-12-14&x=1", "INV-2026-12-14", "INV2-2026-12-14", "report.2026-12-14", "notes/2026-12-14"])("%s", (text) => expect(prettyDates(text, "en", now)).toBe(text));
it("others are written as before", () => {
  expect(prettyDates("due 2026-12-20", "en", now)).toBe("due Sun, Dec 20");
  expect(prettyDates("(2026-12-11) https://site.test/2026-12-14 then 2026-12-20", "en", now)).toBe("(Tomorrow) https://site.test/2026-12-14 then Sun, Dec 20");
  expect(prettyDates("2026-12-20/2026-12-21, 2026-12-20 - 2026-12-21", "en", now)).toBe("Sun, Dec 20/Mon, Dec 21, Sun, Dec 20 - Mon, Dec 21");
});
