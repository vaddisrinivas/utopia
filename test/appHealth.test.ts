// The app health card data (OBS1/HEALTH1): what failed today, newest first, value-free.
import { beforeEach, describe, expect, it } from "vitest";
import { health } from "@utopia/device/health";
import { log } from "@utopia/net/log";

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  globalThis.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } as Storage;
});

describe("health", () => {
  it("is empty when nothing failed", () => {
    expect(health("a")).toEqual({ n: 0, causes: [] });
  });
  it("counts this app's failures only and lists distinct causes, newest first, at most 3", () => {
    log("a", "action", "step one");
    log("a", "action", "step one");
    log("a", "computed", "step two");
    log("a", "action", "step three");
    log("a", "action", "step four");
    log("b", "action", "other app");
    const h = health("a");
    expect(h.n).toBe(5);
    expect(h.causes).toEqual(["action: step four", "action: step three", "computed: step two"]);
  });
  it("forgets failures older than a day", () => {
    log("a", "action", "old");
    expect(health("a", Date.now() + 2 * 86_400_000)).toEqual({ n: 0, causes: [] });
  });
  it("keeps no value after a colon", () => {
    log("a", "action", "Bad value \"Grandma's secret\" at /x");
    expect(JSON.stringify(health("a"))).not.toContain("Grandma");
  });
});
