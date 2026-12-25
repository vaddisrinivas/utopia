// What an update newly asks for includes timed runs, shared lists and a connection that starts changing things; sys- ids stay the shell's.
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { asksMore, extraAsks, parsePackage } from "@utopia/runtime/package";

vi.mock("@utopia/device/lock", () => ({ lockedApp: () => null }));
const ls = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => void ls.set(k, v), removeItem: (k: string) => void ls.delete(k) } });
const { library } = await import("@utopia/device/device");

it("asks again for a new schedule, share or method", () => {
  const conn = (method: string) => [{ id: "c", name: "C", base: "https://api.example.com", ops: { x: { method, path: "/x" } } }] as never;
  const old = { connectors: conn("GET") }, next = { connectors: conn("DELETE"), shares: ["items"], schedule: [{ run: "a", every: "day" }] } as never;
  expect(extraAsks(old, next)).toMatchObject({ shares: ["items"], schedule: [{ run: "a", every: "day" }] });
  expect(extraAsks(old, next).connectors[0]).toContain("DELETE");
  expect(asksMore({}, { shares: ["items"] })).toBe(true);
  expect(asksMore(next, next)).toBe(false);
});

it("refuses an id that begins with sys-", () => {
  const habits = parsePackage(JSON.parse(readFileSync("apps/habits.utopia.json", "utf8")));
  library.install(habits); // the same file under its own id goes in
  expect(() => library.install({ ...habits, utopia: { ...habits.utopia, id: "sys-mine" } })).toThrow(/Utopia's own/);
  expect(library.get("sys-mine")).toBeFalsy();
});
