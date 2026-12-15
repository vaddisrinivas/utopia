import { beforeEach, describe, expect, it, vi } from "vitest";
import { ESLint } from "eslint";
import { clearEgress, egressByDay, egressLog, netFetch } from "../packages/net/fetch";
import { setPolicy } from "../packages/runtime/policy";

const store = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });

beforeEach(() => { store.clear(); clearEgress(); setPolicy(null); globalThis.fetch = vi.fn(async () => new Response("ok", { headers: { "content-length": "2" } })) as never; });

describe("egress log (ADR 0047)", () => {
  it("stores the host only: never path, query or body", async () => {
    await netFetch("notes")("https://api.example.com/secret/path?token=abc", { method: "POST", body: "private words" });
    const [e] = egressLog();
    expect(e).toMatchObject({ app: "notes", host: "api.example.com", method: "POST", out: 13, in: 2, status: 200, allowed: true });
    expect(JSON.stringify(egressLog())).not.toMatch(/secret|token|abc|private/);
  });
  it("refuses a blocked host in one place, and logs the refusal", async () => {
    setPolicy({ hosts: ["good.example"] });
    await expect(netFetch("a")("https://evil.example/x")).rejects.toThrow(/evil\.example/);
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(egressLog()[0]).toMatchObject({ host: "evil.example", allowed: false, why: "policy" });
    await expect(netFetch("a", { gate: "hosts" })("https://api.good.example/x")).resolves.toBeTruthy();
  });
  it("does not log what stays on the device", async () => {
    await netFetch("a")("blob:abc"); await netFetch("a")("data:text/plain,hi");
    expect(egressLog()).toEqual([]);
  });
  it("is capped, and groups hosts by day", async () => {
    const f = netFetch("a");
    for (let i = 0; i < 2100; i++) await f("https://h.example/");
    expect(egressLog().length).toBe(2000);
    expect(egressByDay()[0].hosts[0]).toMatchObject({ host: "h.example", n: 2000 });
    clearEgress();
    expect(egressLog()).toEqual([]);
  });
  it("lint catches a raw fetch", async () => {
    const [r] = await new ESLint().lintText("export const x = () => fetch('https://a.example');", { filePath: "packages/runtime/x.ts" });
    expect(r.messages.some((m) => m.ruleId === "no-restricted-globals")).toBe(true);
    const [ok] = await new ESLint().lintText("import { netFetch } from '../net/fetch';\nconst fetch = netFetch('x');\nexport const x = () => fetch('https://a.example');", { filePath: "packages/runtime/x.ts" });
    expect(ok.messages.some((m) => m.ruleId === "no-restricted-globals")).toBe(false);
  });
});
