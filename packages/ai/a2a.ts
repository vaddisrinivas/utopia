// ADR 0102: Utopia as an A2A (Agent2Agent) server. Transport-free like mcp.ts: the same tools, grants, budget, audit and owner tap, offered as
// an Agent Card (skills = tools) and the JSON-RPC `message/send` call. A data part {tool, args} runs one tool; a text part names a tool with no args.
import type { McpAgent, McpTool, makeMcpServer } from "./mcp";

type Server = ReturnType<typeof makeMcpServer>;
export type A2aTask = { kind: "task"; id: string; status: { state: "completed" | "failed" }; artifacts: { name: string; parts: { kind: "text"; text: string }[] }[] };
type Rpc = { jsonrpc?: string; id?: unknown; method?: string; params?: { message?: { messageId?: string; parts?: { kind: string; text?: string; data?: { tool?: string; args?: Record<string, unknown> } }[] } } };

/** The public card (served at /.well-known/agent-card.json): one skill per tool, no data. */
export const agentCard = (server: Server, url: string, agent?: McpAgent) => ({
  protocolVersion: "0.3.0", name: server.info.name, description: "Utopia apps, data and actions for another agent.", url, version: server.info.version,
  capabilities: { streaming: false, pushNotifications: false }, defaultInputModes: ["application/json", "text/plain"], defaultOutputModes: ["text/plain"],
  skills: server.tools(agent).map((t: McpTool) => ({ id: t.name, name: t.name, description: t.description, tags: ["utopia"] })),
});

/** One JSON-RPC request. Only `message/send` exists; anything else is "method not found". Errors from a tool are a failed task, not a protocol error. */
export async function a2aHandle(server: Server, req: Rpc, agent?: McpAgent) {
  const id = req.id ?? null, fail = (code: number, message: string) => ({ jsonrpc: "2.0", id, error: { code, message } });
  if (req.method !== "message/send") return fail(-32601, "Method not found");
  const parts = req.params?.message?.parts ?? [], data = parts.find((p) => p.kind === "data")?.data, tool = data?.tool ?? parts.find((p) => p.kind === "text")?.text?.trim();
  if (!tool) return fail(-32602, "Send a data part {tool, args} or a text part naming a tool.");
  const r = agent ? await server.callAs(agent, tool, data?.args ?? {}) : await server.call(tool, data?.args ?? {});
  const task: A2aTask = { kind: "task", id: req.params?.message?.messageId ?? `t-${tool}`, status: { state: r.isError ? "failed" : "completed" }, artifacts: [{ name: tool, parts: r.content.map((c) => ({ kind: "text" as const, text: c.text })) }] };
  return { jsonrpc: "2.0", id, result: task };
}
