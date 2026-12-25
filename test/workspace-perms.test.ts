// @no-shell
// ADR 0062 / ADR 0069: workspace grants on capability calls, and invite links.
import { beforeEach, describe, expect, it } from "vitest";
import { workspaceDeny, workspaces, type Workspace } from "@utopia/runtime/perms";
import { execute, useStorage, clear } from "@utopia/runtime/capabilities";
import { keygen } from "@utopia/spec/sign";

const owner = keygen(), admin = keygen();
const ws = (): Workspace => ({ id: "fam", owner: owner.key, groups: { adults: ["*"], kids: ["data.read", "data.query", "!data.write"], admin: ["*"], guests: ["data.*", "!data.write"] }, people: { mum: ["adults"], kid: ["kids"], adm: ["admin"], [admin.key]: ["admin"] }, devices: { d1: { person: "kid" }, d2: { person: "mum" }, d3: { person: "mum", only: ["data.read"] } } });
beforeEach(() => { const m = new Map<string, string>(); (globalThis as { localStorage: unknown }).localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; workspaces.set(ws()); clear(); });
const as = (id: string, kind = "device" as const) => ({ kind, id, workspace: "fam" });

describe("workspace allow/deny", () => {
  it.each([
    ["d1", "data.read", true], ["d1", "data.query", true], ["d1", "data.write", false], ["d1", "file.read", false],
    ["d2", "data.write", true], ["d2", "notes.add", true], ["d3", "data.read", true], ["d3", "data.write", false],
    ["mum", "data.write", true], ["stranger", "data.read", false], ["ghost-device", "data.read", false],
  ])("%s %s -> %s", (id, cap, ok) => expect(workspaceDeny(as(id), cap) === null).toBe(ok));
  it("owner is allowed; local app callers and unknown workspaces are not gated", () => {
    expect(workspaceDeny(as(owner.key), "data.write")).toBeNull();
    expect(workspaceDeny({ kind: "app", id: "notes", workspace: "fam" }, "data.write")).toBeNull();
    expect(workspaceDeny({ kind: "device", id: "x", workspace: "personal" }, "data.write")).toBeNull();
  });
  it("execute() refuses before running", async () => {
    useStorage(() => { throw new Error("must not run"); });
    expect(await execute("data.write", { app: "notes", collection: "n", value: {} }, as("d1"))).toMatchObject({ ok: false, code: "denied" });
  });
});

describe("workspace check covers every branch", () => {
  it("config.* is refused for a non-member before it runs", async () => {
    expect(await execute("config.read", { app: "notes" }, as("stranger"))).toMatchObject({ ok: false, code: "denied" });
    expect(await execute("config.write", { app: "notes" }, as("d1"))).toMatchObject({ ok: false, code: "denied" });
  });
});

it("a workspace whose stored rules can't be read lets nobody in from outside", () => {
  globalThis.localStorage.setItem("utopia:ws:fam", "{damaged");
  expect(workspaceDeny({ kind: "guest", id: "someone", workspace: "fam" }, "data.read")).toMatch(/can't be read/);
  expect(workspaceDeny({ kind: "app", id: "notes", workspace: "fam" }, "data.write")).toBeNull(); // the person at this device still may
});
