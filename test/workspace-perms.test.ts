// ADR 0062 / ADR 0069: workspace grants on capability calls, and invite links.
import { beforeEach, describe, expect, it } from "vitest";
import { acceptInvite, inviteLink, workspaceDeny, workspaces, type Workspace } from "../packages/runtime/perms";
import { execute, useStorage, clear } from "../packages/runtime/capabilities";
import { keygen } from "../packages/sync/sign";
import { guardRows } from "../packages/sync/shared";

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

describe("invite links", () => {
  it("adds a person to the group, once", () => {
    const l = inviteLink("fam", "kids", owner.secret);
    expect(acceptInvite(l, "newkid")).toBe("");
    expect(workspaces.get("fam")!.people.newkid).toEqual(["kids"]);
    expect(workspaceDeny(as("newkid"), "data.read")).toBeNull();
    expect(acceptInvite(l, "other")).toMatch(/already used/);
    expect(workspaces.get("fam")!.people.other).toBeUndefined();
  });
  it("expires", () => {
    const l = inviteLink("fam", "kids", owner.secret, { ttl: 1000, now: 1000 });
    expect(acceptInvite(l, "late", 3000)).toMatch(/expired/);
    expect(acceptInvite(l, "ontime", 1500)).toBe("");
  });
  it("refuses forged, tampered, non-admin and unknown-group links", () => {
    expect(acceptInvite(inviteLink("fam", "kids", keygen().secret), "p")).toMatch(/isn't valid/);
    expect(acceptInvite(inviteLink("fam", "nope", owner.secret), "p")).toMatch(/isn't valid/);
    expect(acceptInvite(inviteLink("fam", "kids", admin.secret), "p")).toBe("");
    const l = inviteLink("fam", "kids", owner.secret), t = JSON.parse(atob(l.slice(10).replace(/-/g, "+").replace(/_/g, "/")));
    t.group = "adults";
    expect(acceptInvite("utopia-ws:" + btoa(JSON.stringify(t)), "p")).toMatch(/isn't valid/);
    expect(acceptInvite("utopia-ws:garbage", "p")).toMatch(/isn't an invite/);
  });
});

describe("workspace check covers every branch", () => {
  it("config.* is refused for a non-member before it runs", async () => {
    expect(await execute("config.read", { app: "notes" }, as("stranger"))).toMatchObject({ ok: false, code: "denied" });
    expect(await execute("config.write", { app: "notes" }, as("d1"))).toMatchObject({ ok: false, code: "denied" });
  });
});

describe("per-record roles on merge (ADR 0088)", () => {
  const rule = { app: "list", table: "items", row: "a", owner: "own", roles: { ed: "editor", vw: "viewer" }, default: "none", at: 1 } as const;
  const before = { items: { a: { t: "milk" }, b: { t: "eggs" } } };
  it("viewer and unlisted edits revert and are kept as conflicts", () => {
    for (const by of ["vw", "stranger"]) {
      const r = guardRows(before, { items: { a: { t: "x" }, b: { t: "eggs" } } }, [rule], by);
      expect(r.rows.items.a).toEqual({ t: "milk" });
      expect(r.conflicts).toMatchObject([{ path: "items/a", other: { t: "x" }, keep: { t: "milk" } }]);
    }
  });
  it("editor edits but cannot delete; owner deletes", () => {
    expect(guardRows(before, { items: { a: { t: "y" }, b: { t: "eggs" } } }, [rule], "ed").conflicts).toEqual([]);
    const d = guardRows(before, { items: { b: { t: "eggs" } } }, [rule], "ed");
    expect(d.rows.items.a).toEqual({ t: "milk" });
    expect(d.conflicts[0]).toMatchObject({ gone: true });
    expect(guardRows(before, { items: { b: { t: "eggs" } } }, [rule], "own").rows.items.a).toBeUndefined();
  });
  it("rows without rules are untouched", () => {
    expect(guardRows(before, { items: { a: { t: "milk" }, b: { t: "z" } } }, [rule], "vw").conflicts).toEqual([]);
  });
});
