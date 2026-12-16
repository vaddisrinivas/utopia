import { afterEach, expect, it } from "vitest";
import { clear, execute, offered } from "../../packages/runtime/capabilities";

afterEach(() => clear());
it("an app can call compute.run and compute.gpu without anyone registering them first (ADR 0065)", async () => {
  clear();
  expect(offered()).not.toContain("compute.run");
  const a = await execute<number>("compute.run", { job: "sum", input: [1, 2, 3] }, { kind: "app", id: "x" });
  expect(a.ok && a.value).toBe(6);
  const b = await execute<{ out: number[] }>("compute.gpu", { op: "double", data: [1, 2] }, { kind: "app", id: "x" });
  expect(b.ok && b.value.out).toEqual([2, 4]);
});
