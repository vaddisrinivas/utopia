// @no-shell
import { afterEach, describe, expect, it } from "vitest";
import { LOCK_KEY, lockedApp } from "../packages/runtime/soloLock";

const g = globalThis as { localStorage?: unknown };
const orig = g.localStorage;
const store = (v?: string) => { g.localStorage = { getItem: (k: string) => (k === LOCK_KEY ? (v ?? null) : null) }; };
afterEach(() => { g.localStorage = orig; });

describe("lockedApp", () => {
  it("is null with no storage", () => { g.localStorage = undefined; expect(lockedApp()).toBeNull(); });
  it("is null with no lock", () => { store(); expect(lockedApp()).toBeNull(); });
  it("is null on bad JSON", () => { store("{nope"); expect(lockedApp()).toBeNull(); });
  it("reads the locked app", () => { store(JSON.stringify({ app: "notes", pin: "x" })); expect(lockedApp()).toBe("notes"); });
});
