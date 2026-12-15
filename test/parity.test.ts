// Parity step 1 (docs/design/parity.md): replay ~20 catalog apps' recorded actions in three time zones and compare each result's hash with the committed one.
// The /debug screen and test/e2e/parity.spec.ts check other engines against the same hashes. An app in the list changed on purpose?
//   PARITY_UPDATE=1 npx vitest run test/parity.test.ts
import { writeFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { APPS, here, recordings, replay, type Recording } from "./parity/replay";

const update = process.env.PARITY_UPDATE === "1";
const { zones, recordings: recs } = recordings;
const j = (v: unknown) => JSON.stringify(v);
/** One step per line, so a changed recording reads as a small diff. */
const fmt = () => `{\n  "about": ${j(recordings.about)},\n  "at": ${j(recordings.at)},\n  "zones": ${j(zones)},\n  "recordings": [\n${recs
  .map((r) => `    { "app": ${j(r.app)}, "steps": [\n${r.steps.map((s) => `      ${j(s)}`).join(",\n")}\n    ], "hash": ${j(Object.fromEntries(zones.map((z) => [z, r.hash[z]])))} }`).join(",\n")}\n  ]\n}\n`;
afterAll(() => {
  process.env.TZ = "UTC";
  if (update) writeFileSync("test/parity/recordings.json", fmt());
});

it("bundles exactly the recorded apps, and leaves the clock and randomness as it found them", async () => {
  expect(Object.keys(APPS).sort()).toEqual([...new Set(recs.map((r) => r.app))].sort());
  expect(recs.length).toBeGreaterThanOrEqual(20);
  const a = await replay(recs[0]), b = await replay(recs[0]);
  expect(a.hash).toBe(b.hash);
  expect(Math.abs(Date.now() - new Date().getTime())).toBeLessThan(1000);
  expect(Date.now()).not.toBe(Date.parse(recordings.at));
  expect(Math.random()).not.toBe(Math.random());
});

// The hashes are for an en-US engine (formatCurrency in shared text); another default locale isn't a parity failure.
describe.skipIf(here().locale !== "en-US").each(zones)("replays in %s", (zone) => {
  beforeAll(() => void (process.env.TZ = zone));
  it.each(recs.map((r): [string, Recording] => [r.app, r]))("%s", async (_, r) => {
    expect(here().recorded).toBe(zone);
    const { hash, out } = await replay(r);
    expect(out.failures, "no action fails").toEqual([]);
    expect(out.errors, "no A2UI errors").toEqual([]);
    if (update) return void (r.hash[zone] = hash);
    expect(hash, `${r.app} in ${zone}: changed on purpose? PARITY_UPDATE=1 npx vitest run test/parity.test.ts`).toBe(r.hash[zone]);
  });
});
