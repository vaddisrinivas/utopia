// @no-shell
// TEST-WILD B2: A deletes a list while B adds to it offline and C renames it, in any order of typing and of coming back.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clock, device, mailbox, promises, random, settle, shuffled, type S } from "./support/wildRounds";

beforeEach(clock);
afterEach(() => void vi.useRealTimers());

const task = (id: string, num: number) => ({ id, text: `[${id}]`, num });
const OTHER = { id: "q", name: "[other]", tasks: [task("q1", 7)] };
const start = { order: ["n"], apps: { n: { name: "Lists", utopia: { id: "n" } } }, data: { n: { projects: [{ id: "p", name: "House", tasks: [task("t1", 1), task("t2", 2), task("gone", 100)] }, OTHER] } } };
const list = (n: S) => (n.projects as S[] | undefined)?.find((x) => x.id === "p");

describe("B2: a list deleted, added to and renamed at once", () => {
  it("nothing typed is lost, nothing deleted before comes back, all three end the same", async () => {
    const r = random(2024122402);
    for (let run = 0; run < 30; run++) {
      const box = mailbox(), devs = [device(start), device(start), device(start)], [a, b, c] = devs;
      await settle(box.io, devs);
      a.change((n) => (list(n)!.tasks = list(n)!.tasks.filter((x: S) => x.id !== "gone")));
      await settle(box.io, devs);
      const added = Array.from({ length: 1 + r(3) }, (_, i) => task(`add${run}-${i}`, 10 + r(50))), name = `[name${run}]`;
      const typing = shuffled(r, [
        () => a.change((n) => (n.projects = n.projects.filter((x: S) => x.id !== "p"))),
        () => b.change((n) => list(n)!.tasks.push(...added.map((x) => ({ ...x })))),
        () => c.change((n) => (list(n)!.name = name)),
      ]);
      typing.forEach((f) => f());
      const order = shuffled(r, [0, 1, 2]), what = `run ${run}, back in order ${order.join("")}`;
      await settle(box.io, order.map((i) => devs[i]));
      await settle(box.io, devs);
      promises(devs, box, [name, ...added.map((x) => x.text), "[other]"], what);
      const projects = a.lib.data.n.projects as S[], shown = list(a.lib.data.n);
      expect(projects.find((x) => x.id === "q"), `${what}: the other list changed`).toEqual(OTHER);
      if (!shown) expect(a.clashes().length, `${what}: the list is gone and nothing offers it back`).toBeGreaterThan(0);
      const tasks: S[] = shown?.tasks ?? [], typed = new Map([task("t1", 1), task("t2", 2), ...added].map((x) => [x.id, x.num]));
      expect(tasks.map((x) => x.id), `${what}: a task deleted before is back`).not.toContain("gone");
      expect(tasks.reduce((s, x) => s + x.num, 0), `${what}: the sum`).toBe(tasks.reduce((s, x) => s + (typed.get(x.id) ?? NaN), 0));
    }
  }, 120_000);
});
