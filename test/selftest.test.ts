// Apps that test themselves (test/support/selftest.ts): generic rules over every app, plus the rules an app states in its `tests` key.
// Daily: a seeded sample of apps and the ten core apps. Full pass: SELFTEST_ALL=1, in parts with SELFTEST_PART=1/4 ... 4/4.
// Also SELFTEST_SEED=n, SELFTEST_APPS=id,id, SELFTEST_DIR=<folder of *.utopia.json>, SELFTEST_OUT=<file for the findings as JSON>.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";
import { selftest, type Finding, type Tally } from "./support/selftest";
// @ts-expect-error tsx-only script path
import { runCases } from "../scripts/devkit.mts";

let offered: (() => void) | undefined, held: Record<string, unknown> | undefined;
vi.mock("@utopia/util/toast", () => ({ toast: (_m: string, undo?: () => void) => void (offered = undo) }));
vi.mock("@utopia/device/device", async (orig) => ({ ...(await orig<object>()), library: { ...(await orig<{ library: object }>()).library, data: () => held, save: (_id: string, d: Record<string, unknown>) => void (held = d) } }));
const { offerUndo } = await import("@utopia/device/rowUndo");

const env = process.env, seed = Number(env.SELFTEST_SEED) || 7, dir = env.SELFTEST_DIR ?? "apps", SAMPLE = 16;
const CORE = ["workspace", "fitness", "food", "party-game", "home-finder", "ar-sports", "media-studio", "automations", "live-hub", "echo-game"];
const ids = readdirSync(dir).filter((f) => f.endsWith(".utopia.json")).map((f) => f.slice(0, -".utopia.json".length)).sort();
const [part, parts] = (env.SELFTEST_PART ?? "1/1").split("/").map(Number);
const chosen = env.SELFTEST_APPS ? env.SELFTEST_APPS.split(",")
  : env.SELFTEST_ALL ? ids.filter((_, i) => i % parts === part - 1)
    : [...new Set([...CORE.filter((c) => ids.includes(c)), ...fc.sample(fc.shuffledSubarray(ids, { minLength: SAMPLE, maxLength: SAMPLE }), { seed, numRuns: 1 })[0]])];

/** Refusals of calls no screen can send, each confirmed by hand with the screen's own event (reports/SELFTEST.md). Only these words from these actions. */
const KNOWN: [string, string, string][] = [
  ["grid-duel", "play", "Array index expected"], // add twice sends a square button's event without its square
  ["group-plan", "vote", "option: required"], // add twice sends "I can" without the option it sits on
  ["studio-os", "stop_timer", "no projects row with id"], // the harness types into the running timer's project, which is picked from the projects
  ["studio-os", "doc_accept", "can't go from"], // the button shows only on a sent quote; the harness opens a draft
  ["studio-os", "doc_decline", "can't go from"],
  ["sleep-wind-down", "edit_ev", "Invalid time value"], // sends a row of another list; only evening rows carry this button
];
const known = (f: Finding) => f.rule === "action-fails" && KNOWN.some(([a, n, d]) => f.app === a && f.action === n && f.detail.includes(d));

const undo = (before: Record<string, unknown>, after: Record<string, unknown>) => {
  offered = undefined; held = after;
  offerUndo("app", before as never, after as never);
  if (!offered) return;
  (offered as () => void)();
  return held;
};

describe("apps test themselves", () => {
  it(`${chosen.length} apps keep the rules (seed ${seed})`, async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-06-15T12:00:00Z") });
    const tally: Tally = { actions: new Set(), runs: 0, lists: 0, unexercised: [] }, found: Finding[] = [];
    let stated = 0;
    const report = () => env.SELFTEST_OUT && writeFileSync(env.SELFTEST_OUT, JSON.stringify({ summary: summary(), found, unexercised: tally.unexercised }, null, 1));
    const summary = () => ({ seed, apps: done, of: chosen.length, actions: tally.actions.size, runs: tally.runs, lists: tally.lists, stated, unexercised: tally.unexercised.length });
    let done = 0;
    for (const id of chosen) {
      if (done % 20 === 0) report(); // a long pass leaves what it has
      done++;
      const raw = JSON.parse(readFileSync(`${dir}/${id}.utopia.json`, "utf8"));
      for (const f of await selftest(raw, seed, undo, tally)) if (known(f)) console.log(`expected refusal: ${f.app} ${f.action}`); else found.push(f);
      if (!raw.tests?.length) continue;
      try {
        const { results } = await runCases(raw);
        stated += results.length;
        for (const r of results) if (!r.ok) found.push({ app: id, rule: "stated", action: r.name, detail: r.problems.join("; ").slice(0, 300) });
      } catch (e) { found.push({ app: id, rule: "stated", action: "tests", detail: (e as Error).message.slice(0, 300) }); }
    }
    vi.useRealTimers();
    report();
    console.log(JSON.stringify(summary()));
    expect(found.map((f) => `${f.app} ${f.action}: ${f.rule}: ${f.detail}`), `seed ${seed}`).toEqual([]);
  }, env.SELFTEST_ALL ? 6 * 3_600_000 : 1_800_000);
});
