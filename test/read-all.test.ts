// A phone runs about a thousand app files the first time Search or Discover opens. After a live update each is plain text, and all of them in one go held the screen for 4 to 5 seconds.
import { afterEach, expect, it, vi } from "vitest";
import { readAll, type Ctx } from "@utopia/runtime/readAll";

afterEach(() => void vi.restoreAllMocks());

/** `n` files that take 5 ms each on a clock of the test's own: `read()` says how many have run. */
const shelf = (n: number) => {
  let now = 0, done = 0;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  const ctx = Object.assign(async (k: string) => { now += 5; done++; return Number(k) % 2 ? { default: { k } } : { k }; }, { keys: () => Array.from({ length: n }, (_, i) => String(i)) }) as unknown as Ctx<{ k: string }>;
  return { ctx, read: () => done };
};

it("lets the screen work between the files instead of running them all in one go", async () => {
  const { ctx, read } = shelf(200), seen = [0];
  let on = true;
  const tick = () => { seen.push(read()); if (on) setTimeout(tick); };
  setTimeout(tick);
  await readAll(ctx);
  on = false;
  seen.push(read());
  expect(read()).toBe(200);
  expect(Math.max(...seen.slice(1).map((x, i) => x - seen[i]))).toBeLessThan(40); // a slice is 4 files; all 200 at once is the fault
});

it("gives every file, with or without a default export, in the order of the keys", async () => {
  const { ctx } = shelf(30);
  expect((await readAll(ctx)).map((x) => x.k)).toEqual(ctx.keys());
});

it("fails when a file fails", async () => {
  const bad = Object.assign(async () => { throw new Error("broken file"); }, { keys: () => ["a"] }) as unknown as Ctx<object>;
  await expect(readAll(bad)).rejects.toThrow("broken file");
});
