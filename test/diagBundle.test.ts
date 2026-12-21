// The diagnostics bundle (OBS1/DIAG1): allow-listed fields only, capped, no content.
import { beforeEach, describe, expect, it } from "vitest";
import { bundle } from "@utopia/device/log";
import { log } from "@utopia/net/log";

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  globalThis.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } as Storage;
});

describe("diagnostics bundle", () => {
  it("has exactly the allow-listed top-level fields", () => {
    const b = bundle({ apps: [{ id: "a", rev: "r1" }], device: "phone", storage: { used: 5, quota: 10 }, now: 0 });
    expect(Object.keys(b).sort()).toEqual(["apps", "at", "build", "contracts", "device", "events", "format", "storage"]);
    expect(b.apps).toEqual([{ id: "a", rev: "r1" }]);
    expect(b.storage).toEqual({ used: 5, quota: 10 });
    expect(b.at).toBe("1970-01-01T00:00:00.000Z");
  });
  it("keeps the newest 50 events and no value, secret, URL or code fragment", () => {
    const secrets = [["sk", "ant", "SECRET123"].join("-"), ["hunter2", "davpass"].join("-"), ["SYNC", "CODE", "xyz"].join("-"), "https://relay.example/room?token=abc999", "Grandma's secret recipe"];
    for (let i = 0; i < 60; i++) log("a", "action", `step ${i}`);
    log("a", "action", `Bad value "${secrets[4]}" at /x`);
    log("", "sync", `fetch ${secrets[3]} failed: key ${secrets[0]} code ${secrets[2]} ${secrets[1]}`);
    const text = JSON.stringify(bundle({ apps: [], device: "web" }));
    expect(JSON.parse(text).events).toHaveLength(50);
    for (const s of secrets) expect(text).not.toContain(s);
    for (const bit of ["Grandma", "recipe", "abc999", "hunter2", "relay.example"]) expect(text).not.toContain(bit);
  });
  it("turns a non-number storage figure into null and clips the device class", () => {
    const b = bundle({ apps: [], device: "x".repeat(99), storage: { used: NaN, quota: "9" as unknown as number } });
    expect(b.storage).toEqual({ used: null, quota: null });
    expect(b.device).toHaveLength(24);
  });
});
