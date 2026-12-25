// An app that moves to a family's template keeps what a person could tap and see in 2.8.7: every device feature, every site it looks things up on, every view.
import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { shipped } from "./support/families";
import { reach } from "./support/tappable";

const was = JSON.parse(readFileSync("test/fixtures/taps-2.8.7.json", "utf8")) as { what: string[]; apps: Record<string, string> };
/** Taken out on purpose, with what a person has instead. A part that is only missing belongs back in the app's `with`, not here. */
const INSTEAD: Record<string, string[]> = {
  "Plot: the date lies ahead, so 'Next 7 days' and the calendar stand where 'Last 2 weeks' was empty": ["big-purchase", "birthday-tracker", "booking-calendar", "deal-radar", "followup-email-nudges", "game-nights", "gigstub-upcoming", "hiring-open-roles", "hiring-reference-checks", "loan-clock", "museum-visits", "network-notes", "pixelpile-wishlist", "price-increase", "pta-fundraiser", "savings-goals", "sitter-bookings", "sneaker-drops", "solecase-releases", "stay-book"],
  "health: it wrote steps into a field that is no step count": ["blood-pressure", "mood-daily-checkin", "protein-tracker", "sleep-hygiene"],
  "fetch openlibrary.org: a booking code is no book": ["stay-book"],
  "Chart: drawn as Plot, by day and by month": ["allowance-bank"],
  "Progress: drawn as Plot, by month": ["bill-calendar"],
  "Embed: an example page of the guide": ["workspace"],
};

it("no app lost what a person could tap or see in 2.8.7", () => {
  const lost = Object.entries(was.apps).flatMap(([id, had]) => {
    if (!existsSync(`apps/${id}.utopia.json`)) return [`${id}: the app itself`];
    const now = new Set(reach(shipped(id)));
    return had.split(" ").filter(Boolean).map((n) => was.what[parseInt(n, 36)]).filter((x) => !now.has(x) && !Object.entries(INSTEAD).some(([why, ids]) => why.startsWith(`${x}:`) && ids.includes(id))).map((x) => `${id}: ${x}`);
  });
  expect(Object.keys(was.apps).length).toBe(960);
  expect(lost).toEqual([]);
}, 120_000);
