// ADR 0100: Utopia as an A2A server: the card lists the same tools as MCP, message/send runs one tool through the same consent gate.
import { describe, expect, it } from "vitest";
import { a2aHandle, agentCard } from "@utopia/ai/a2a";
import { makeMcpServer, type McpDeps } from "@utopia/ai/mcp";
import type { Action } from "@utopia/runtime/registry";

const ACTIONS: Record<string, Action[]> = {
  notes: [{ app: "notes", appName: "Notes", icon: "📝", action: "add", name: "Add note", args: [{ name: "title", type: "text" }] }],
  secret: [{ app: "secret", appName: "Secret", action: "wipe", name: "Wipe", args: [] }],
};
const server = () => makeMcpServer({
  apps: () => [{ id: "notes", name: "Notes" }, { id: "secret", name: "Secret" }],
  actions: (app) => (app ? ACTIONS[app] ?? [] : Object.values(ACTIONS).flat()),
  run: async (app, action) => ({ ok: true, text: `ran ${app}.${action}` }),
  allowed: (app) => app === "notes",
} as McpDeps);

describe("A2A server", () => {
  it("the card has one skill per offered tool and none for apps that are not opted in", () => {
    const card = agentCard(server(), "https://example.test/a2a");
    const ids = card.skills.map((s) => s.id);
    expect(ids).toContain("list_apps");
    expect(ids).toContain("notes.add");
    expect(ids).not.toContain("secret.wipe");
    expect(card.url).toBe("https://example.test/a2a");
    expect(card.capabilities.streaming).toBe(false);
  });

  it("message/send with a data part runs the tool and returns a completed task", async () => {
    const r = await a2aHandle(server(), { jsonrpc: "2.0", id: 7, method: "message/send", params: { message: { messageId: "m1", parts: [{ kind: "data", data: { tool: "notes.add", args: { title: "x" } } }] } } });
    expect(r).toMatchObject({ id: 7, result: { kind: "task", id: "m1", status: { state: "completed" }, artifacts: [{ name: "notes.add", parts: [{ kind: "text", text: "ran notes.add" }] }] } });
  });

  it("a tool for an app that is not shared is a failed task, not a protocol error", async () => {
    const r = await a2aHandle(server(), { id: 1, method: "message/send", params: { message: { parts: [{ kind: "data", data: { tool: "secret.wipe" } }] } } });
    expect(r).toMatchObject({ result: { status: { state: "failed" } } });
  });

  it("a text part names a tool; no tool and unknown methods are JSON-RPC errors", async () => {
    expect(await a2aHandle(server(), { id: 2, method: "message/send", params: { message: { parts: [{ kind: "text", text: " list_apps " }] } } })).toMatchObject({ result: { status: { state: "completed" } } });
    expect(await a2aHandle(server(), { id: 3, method: "message/send", params: { message: { parts: [] } } })).toMatchObject({ error: { code: -32602 } });
    expect(await a2aHandle(server(), { id: 4, method: "tasks/get" })).toMatchObject({ error: { code: -32601 } });
  });
});
