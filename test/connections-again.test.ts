// Settings › Connections: a key that was given for another address isn't shown as connected (ADR 0191), and connecting again leaves the apps as they are.
import { readFileSync } from "node:fs";
import { beforeEach, expect, it, vi } from "vitest";

const secrets = vi.hoisted(() => new Map<string, string>());
vi.mock("@utopia/net/secrets", () => ({ secret: (n: string) => secrets.get(n) ?? "", setSecret: (n: string, v: string) => void (v ? secrets.set(n, v) : secrets.delete(n)) }));
const { connections } = await import("../src/shell/sys/connections");
const { scope } = await import("../src/shell/capabilities");
const { allowApp, appsFor, cred, setCred, setServer } = await import("@utopia/runtime/connectors");

beforeEach(() => {
  const ls = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => void ls.set(k, v), removeItem: (k: string) => void ls.delete(k), key: (i: number) => [...ls.keys()][i] ?? null, get length() { return ls.size; } });
});
it("says Reconnect while the key belongs to another address, and connecting again switches no app back on", async () => {
  vi.stubGlobal("fetch", async (_: string, init: { body: string }) => new Response(JSON.stringify({ jsonrpc: "2.0", id: JSON.parse(init.body).id, result: { tools: [{ name: "find", inputSchema: { type: "object" } }] } }), { headers: { "content-type": "application/json" } }));
  setServer("mcp-shop", { id: "mcp-shop", name: "Shop", transport: "mcp", base: "https://new.example/mcp", auth: { type: "bearer" }, ops: {} } as never);
  setCred("mcp-shop", { token: "t", to: "https://old.example " });
  await connections.warm!();
  const row = () => (connections.state!() as { list: { key: string; sub: string; icon: string }[] }).list.find((x) => x.key === "mcp-shop")!, ops = scope(JSON.parse(readFileSync("apps/system/connections.utopia.json", "utf8")).utopia.capabilities, true);
  expect([row().sub, row().icon]).toEqual([expect.stringMatching(/^Reconnect/), "link-off"]);
  allowApp("mcp-shop", "assistant", false);
  expect(await ops.run("connections.connect", { key: "mcp-shop", token: "t2" })).toMatch(/Shop connected/);
  expect([row().sub, cred("mcp-shop")!.token, appsFor("mcp-shop")]).toEqual([expect.stringMatching(/^Connected/), "t2", []]);
  setCred("mcp-shop", null);
  await ops.run("connections.connect", { key: "mcp-shop", token: "t3" });
  expect(appsFor("mcp-shop")).toEqual(["assistant"]); // the first time they are
});
