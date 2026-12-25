// What a first MCP client learns: how to behave, which tools only read, the guides it needs, and what to do when nothing is shared.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import { makeMcpServer, type McpDeps } from "@utopia/ai/mcp";
import { sdk } from "@utopia/runner/mcpHttp";

const deps = (offered: string[]): McpDeps => ({
  apps: () => [{ id: "habits", name: "Habits" }, { id: "money", name: "Money" }],
  actions: (app) => [{ app: app!, appName: app!, action: "add", name: "Add", args: [] }, { app: app!, appName: app!, action: "clear", name: "Clear", args: [] }] as never,
  run: async () => ({ ok: true, text: "" }),
  read: () => ({}),
  allowed: (id) => offered.includes(id),
});
const connect = async (offered: string[]) => {
  const [a, b] = InMemoryTransport.createLinkedPair(), client = new Client({ name: "t", version: "1" });
  await sdk(makeMcpServer(deps(offered))).connect(a);
  await client.connect(b);
  return client;
};
const said = (r: unknown) => (r as { content: { text: string }[] }).content[0].text;

describe("a first MCP client", () => {
  it("is told the rules that always hold", async () => {
    expect((await connect([])).getInstructions()).toMatch(/Change only what was asked|Rules that always hold/);
  });
  it("sees which tools only read and which take something away", async () => {
    const tools = (await (await connect(["habits"])).listTools()).tools, of = (n: string) => tools.find((t) => t.name === n)!.annotations;
    expect(of("list_apps")).toMatchObject({ readOnlyHint: true });
    expect(of("read_app")).toMatchObject({ readOnlyHint: true });
    expect(of("habits.add")).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    expect(of("habits.clear")).toMatchObject({ readOnlyHint: false, destructiveHint: true });
  });
  it("can fetch the app format and the two guides", async () => {
    const c = await connect([]), all = (await c.listResources()).resources;
    expect(all.map((r) => r.uri)).toEqual(["utopia://app.schema.json", "utopia://skills/developer.md", "utopia://skills/user.md"]);
    for (const r of all) expect(((await c.readResource({ uri: r.uri })).contents[0] as { text: string }).text.length, r.uri).toBeGreaterThan(1000);
  });
  it("is told how an app gets shared when none is, and never which apps there are", async () => {
    const c = await connect([]);
    for (const [name, args] of [["list_apps", {}], ["read_app", { app: "money" }], ["money.add", {}]] as const) {
      const text = said(await c.callTool({ name, arguments: args }));
      expect(text, name).toContain("UTOPIA_MCP_APPS");
      expect(text, name).not.toMatch(/habits|Habits|Money/);
    }
  });
});
