// Managed policy (H081) and the egress/permission audit (H082).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { aiAllowed, hostAllowed, permAllowed, pinPolicyKey, policy, relayAllowed, sourceAllowed } from "@utopia/net/egress";
import { putPolicy } from "./support/policy";
import { audit, auditCsv, checkNative, perms } from "@utopia/runtime/perms";
import { runAs, connCalls, connCsv, setBuiltIns, setCred, allowApp, type Connector } from "@utopia/runtime/connectors";
import { keygen, sign } from "@utopia/spec/sign";

const def: Connector = { id: "svc", name: "Svc", base: "https://api.example.com", auth: { type: "none" }, ops: { get: { method: "GET", path: "/x" } } as never };
beforeEach(() => {
  const ls = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => void ls.set(k, v), removeItem: (k: string) => void ls.delete(k) });
});

describe("policy file", () => {
  it("no policy limits nothing", () => {
    expect(hostAllowed("https://a.b")).toBe(true);
    expect(permAllowed("camera")).toBe(true);
    expect(aiAllowed("Claude")).toBe(true);
  });
  it("allow-lists match the host and its subdomains; deny stops a permission", () => {
    expect(putPolicy({ hosts: ["example.com"], relays: ["https://relay.corp"], ai: ["Claude", "ai.corp"], sources: ["apps.corp"], deny: ["camera"] })).toBe("");
    expect(hostAllowed("https://api.example.com/x")).toBe(true);
    expect(hostAllowed("https://evil-example.com")).toBe(false);
    expect(relayAllowed("https://relay.corp/")).toBe(true);
    expect(relayAllowed("https://other.net")).toBe(false);
    expect(aiAllowed("claude")).toBe(true);
    expect(aiAllowed("OpenAI")).toBe(false);
    expect(aiAllowed("ai.corp")).toBe(true);
    expect(sourceAllowed("https://apps.corp/index.json")).toBe(true);
    expect(sourceAllowed("https://x.net/index.json")).toBe(false);
    expect(permAllowed("camera")).toBe(false);
    expect(checkNative("a", "scan")).toMatch(/administrator/);
  });
  it("refuses malformed files and clearing restores no limits", () => {
    expect(putPolicy("{")).toMatch(/JSON/);
    expect(putPolicy({ hosts: "x" })).toMatch(/hosts/);
    expect(putPolicy({ nope: [] })).toMatch(/Unknown/);
    putPolicy({ deny: ["camera"] });
    putPolicy(null);
    expect(policy()).toEqual({});
  });
  it("with a pinned key only a file signed by it is taken", () => {
    const k = keygen(), other = keygen();
    pinPolicyKey(k.key);
    expect(putPolicy({ hosts: ["a.com"] })).toMatch(/signed/);
    expect(putPolicy(sign({ hosts: ["a.com"] }, other.secret))).toMatch(/signed/);
    expect(putPolicy(sign({ hosts: ["a.com"] }, k.secret))).toBe("");
    expect(policy().hosts).toEqual(["a.com"]);
  });
});

describe("audit", () => {
  it("records permission switches and exports them", () => {
    perms.allow("app1", "camera", false);
    perms.allow("app1", "camera", true);
    expect(audit().map((c) => c.on)).toEqual([true, false]);
    expect(auditCsv().split("\n")[1]).toMatch(/,app1,camera,allowed$/);
  });
  it("logs a call's host and bytes and refuses a host the policy forbids", async () => {
    setBuiltIns({ svc: def });
    setCred("svc", { token: "t" });
    allowApp("svc", "app1");
    const f = (async () => new Response("{}", { headers: { "content-length": "2", "content-type": "application/json" } })) as typeof fetch;
    await runAs("app1", { key: "svc", def, own: false }, "get", {}, f);
    expect(connCalls()[0]).toMatchObject({ app: "app1", host: "api.example.com", bytes: 2, ok: true });
    expect(connCsv()).toMatch(/api\.example\.com,2,true/);
    putPolicy({ hosts: ["other.com"] });
    await expect(runAs("app1", { key: "svc", def, own: false }, "get", {}, f)).rejects.toThrow(/administrator/);
  });
});

describe("policy on AI and relay", () => {
  it("a provider outside the list gives no client", async () => {
    const { client } = await import("@utopia/ai/ai");
    putPolicy({ ai: ["Claude"] });
    expect(client("sk-ant-x")).not.toBeNull();
    expect(client("", "", "https://api.openai.com/v1")).toBeNull();
    expect(client("sk-proj-x")).toBeNull();
  });
});
