// The diagnostics log: capped, value-free, and the health threshold.
import { beforeEach, describe, expect, it } from "vitest";
import { diagnostics } from "@utopia/device/log";
import { clean, events, log, unhealthy } from "@utopia/net/log";

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  globalThis.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } as Storage;
});

describe("log", () => {
  it("keeps the newest 300", () => {
    for (let i = 0; i < 305; i++) log("a", "action", `step ${i}`);
    expect(events()).toHaveLength(300);
    expect(events()[0].msg).toBe("step 304");
  });
  it("copy holds no data values or secrets", () => {
    const secrets = ["sk-ant-SECRET123", "hunter2-davpass", "SYNC-CODE-xyz", "https://relay.example/room?token=abc999", "Grandma's secret recipe"];
    log("a", "action", `add needs a list at /notes, but it starts as ${secrets[4]}`);
    log("a", "action", `Bad value "${secrets[4]}" at /x`);
    log("", "sync", `fetch ${secrets[3]} failed: key ${secrets[0]} code ${secrets[2]} ${secrets[1]}`);
    log("a", "computed", `computed /total: Unknown function ${secrets[1]}`);
    const out = diagnostics([{ id: "a", rev: "r2" }], 5);
    for (const s of secrets) expect(out).not.toContain(s);
    expect(out).toContain("add needs a list at /notes");
    expect(out).toContain("a r2");
    expect(out).toMatch(/Contracts:\n  app\.file \d+\.\d+\.\d+\n/); // the contract versions this build reads and writes (contracts/registry.ts)
    expect(out).toMatch(/\n  data\.sync\.snapshot \d+\.\d+\.\d+\n/);
    expect(out).toMatch(/^Utopia \S+ · /);
    for (const bit of ["Grandma", "secret", "recipe", "abc999", "hunter2"]) expect(out).not.toContain(bit); // no fragment of a value either
  });
  it("clean keeps a path, drops what follows a colon", () => {
    expect(clean("computed /s/n: boom 42")).toBe("computed /s/n");
    expect(clean("remove needs an id at /todos")).toBe("remove needs an id at /todos");
    expect(clean(`Bad value "it's a \\"big\\" one" at /x`)).toBe("Bad value at /x");
    expect(clean("set needs a list at /x, but it starts as \"cut sho")).toBe("set needs a list at /x");
    expect(clean("This action is doing too much")).toBe("This action is doing too much");
    expect(clean("Notes isn't switched on for workflows")).toBe("Notes isn't switched on for workflows");
  });
  it("marks an app with 3 failures in the last day, not 2, not old ones", () => {
    log("a", "action", "x");
    log("a", "computed", "y");
    expect(unhealthy("a")).toBe(false);
    log("a", "action", "z");
    expect(unhealthy("a")).toBe(true);
    expect(unhealthy("a", Date.now() + 2 * 86_400_000)).toBe(false);
    for (let i = 0; i < 3; i++) log("b", "sync", "s");
    expect(unhealthy("b")).toBe(false);
  });
});
