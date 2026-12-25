// Seven apps lost a control when they moved to their family's template. Each is back: the +1 on a row, the Start/Stop timer, the fact you can say.
import { execFileSync } from "node:child_process";
import { afterEach, expect, it, vi } from "vitest";
import { later, startClock } from "./support/apart";
import { open, shipped } from "./support/families";

const was = (id: string) => execFileSync("git", ["show", `v2.8.7:apps/${id}.utopia.json`], { encoding: "utf8", maxBuffer: 1e8 });
const has = (json: string, event: string) => json.replaceAll(" ", "").includes(`"name":"${event}"`);
afterEach(() => { vi.useRealTimers(); });

it.each([["loyalty-stamps", "bump", "bump"], ["no-spend-days", "bump", "bump"], ["stall-sales", "bump", "bump"], ["streak-daily-habits", "bump", "bump"], ["lead-tracker", "timer_toggle", "timer_toggle"], ["quarter-okrs", "timer_toggle", "timer_toggle"], ["quizzard-facts", "dictate", "say_title"]])("%s can still do what 2.8.7's %s did", (id, then, now) => {
  expect(has(was(id), then)).toBe(true);
  expect(has(JSON.stringify(shipped(id)), now)).toBe(true);
});

it.each([["lead-tracker", "leads", "company", "value"], ["quarter-okrs", "keyresults", "kr", "progress"]])("%s: stopping the timer adds the minutes, as in 2.8.7", async (id, list, title, num) => {
  startClock();
  const a = open(shipped(id), { [list]: [] });
  await a.act("timer_toggle"); later(); later(); await a.act("timer_toggle");
  expect(a.rows(list)).toMatchObject([{ [title]: "Timed", [num]: 2 }]);
});
