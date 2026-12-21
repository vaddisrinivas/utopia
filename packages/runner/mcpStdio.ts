// Utopia as an MCP server over stdio (desktop and dev, docs/design/mcp.md): the same tools as the HTTP endpoint, for an agent that launches us as a
// child process. Whoever starts the process is the owner unless `agent` scopes it to one agent member's grants. Node only.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import { makeMcpServer, type McpAgent, type McpDeps } from "@utopia/ai/mcp";
import { sdk } from "./mcpHttp";

/** Serve the tools on `transport` (default: this process's stdin/stdout). Returns a function that closes it. */
export async function serveMcp(deps: McpDeps, o: { agent?: McpAgent; transport?: Transport } = {}): Promise<() => Promise<void>> {
  const server = sdk(makeMcpServer(deps), o.agent);
  await server.connect(o.transport ?? new StdioServerTransport());
  return () => server.close();
}
