// Utopia as an MCP server: `tsx scripts/mcp.mts` (stdio, for a desktop agent that launches it) or `tsx scripts/mcp.mts --http <port>` (a bearer-token endpoint).
// Headless like the runner (scripts/runner.mts): the device code reads the same store. Env: UTOPIA_STORE (data file), UTOPIA_MCP_TOKEN (the owner's token;
// agents use the tokens their workspace gave them), UTOPIA_MCP_APPS (comma list of app ids offered, default none), UTOPIA_MCP_AGENT (stdio: scope this
// process to that agent token). Nothing is offered until the owner lists apps: off by default, like a fresh connector.
import { createServer } from "node:http";
import { loadConfig } from "../packages/runner/config";
import { fileStore } from "../packages/runner/store";

Object.defineProperty(globalThis, "localStorage", { configurable: true, value: fileStore(loadConfig().store) });
await import("../packages/runner/node-register.mjs");
const { library } = await import("../packages/device/device");
const { actions } = await import("../packages/runtime/registry");
const { run } = await import("../packages/runtime/capabilities");
const { workspaceAgent } = await import("../packages/runner/mcp");
const { mcpListener } = await import("../packages/runner/mcpHttp");
const { serveMcp } = await import("../packages/runner/mcpStdio");

const offered = new Set((process.env.UTOPIA_MCP_APPS ?? "").split(",").map((s) => s.trim()).filter(Boolean));
const deps = {
  apps: () => library.all().map((a) => ({ id: a.utopia.id, name: a.name, icon: a.utopia.icon })),
  actions,
  run: (app: string, action: string, args: Record<string, unknown>) => run({ cap: `${app}.${action}`, args, caller: { kind: "mcp", id: "outside" }, approved: false }),
  read: (app: string) => library.data(app),
  keep: (app: string) => (library.keep(app, "Before an outside agent changed it"), { app, at: library.history(app)[0]?.at ?? 0 }),
  agent: workspaceAgent,
  allowed: (id: string) => offered.has(id) && !!library.get(id),
  token: process.env.UTOPIA_MCP_TOKEN,
};
const http = process.argv.indexOf("--http");
if (http > 0) {
  const port = Number(process.argv[http + 1] ?? 8788);
  createServer(mcpListener(deps)).listen(port, () => console.error(`[mcp] listening on :${port}`));
} else {
  const agent = process.env.UTOPIA_MCP_AGENT ? workspaceAgent(process.env.UTOPIA_MCP_AGENT) : undefined;
  if (process.env.UTOPIA_MCP_AGENT && !agent) { console.error("[mcp] UTOPIA_MCP_AGENT isn't an agent in any workspace here."); process.exit(1); }
  await serveMcp(deps, { agent: agent ?? undefined });
}
