// The MCP server's wire side (docs/design/mcp.md): the official SDK's Server + Streamable-HTTP transport over node:http, in front of
// the tools in ./mcp.ts. Node only (the runner); the in-app assistant uses ./mcp.ts directly. Every request must carry the owner's
// bearer token; without it, or with none configured, the server answers 401.
import type { IncomingMessage, ServerResponse } from "node:http";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { makeMcpServer, type McpDeps } from "./mcp";

const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "POST,OPTIONS", "access-control-allow-headers": "content-type,authorization,mcp-session-id,mcp-protocol-version,accept" };
const MAX = 1 << 20;
const bearer = (h: string | string[] | undefined) => (/^Bearer (.+)$/i.exec(Array.isArray(h) ? h[0] ?? "" : h ?? "")?.[1] ?? "").trim();
const bodyOf = (req: IncomingMessage, max: number) => new Promise<string | null>((done) => {
  const parts: Buffer[] = [];
  let n = 0;
  req.on("data", (b: Buffer) => { (n += b.length) <= max && parts.push(b); });
  req.on("end", () => done(n > max ? null : Buffer.concat(parts).toString("utf8")));
  req.on("error", () => done(null));
});
const errBody = (code: number, message: string) => JSON.stringify({ jsonrpc: "2.0", id: null, error: { code, message } });

/** A fresh SDK server (one per request: stateless) answering `tools/list` and `tools/call` from the tools. */
const sdk = (m: ReturnType<typeof makeMcpServer>) => {
  const s = new Server(m.info, { capabilities: { tools: { listChanged: false } } });
  s.setRequestHandler(ListToolsRequestSchema, () => ({ tools: m.tools() }));
  s.setRequestHandler(CallToolRequestSchema, ({ params }) => m.call(params.name, params.arguments ?? {}));
  return s;
};

/** A `node:http` request listener for the MCP endpoint: POST a JSON-RPC message, the SDK answers it (JSON; 202 for a notification). */
export function mcpListener(deps: McpDeps) {
  const m = makeMcpServer(deps);
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const send = (code: number, body?: string) => (res.writeHead(code, { "content-type": "application/json", ...CORS }), res.end(body));
    if (req.method === "OPTIONS") return void res.writeHead(204, CORS), void res.end();
    if (req.method !== "POST") return void send(405, errBody(-32600, "POST a JSON-RPC message"));
    if (!deps.token || bearer(req.headers.authorization) !== deps.token) return void send(401, errBody(-32001, "Unauthorized: present the owner's MCP token."));
    const raw = await bodyOf(req, MAX);
    if (raw === null) return void send(413, errBody(-32600, "Too big"));
    let msg: unknown;
    try { msg = JSON.parse(raw || ""); } catch { return void send(400, errBody(-32700, "Parse error")); }
    for (const [k, v] of Object.entries(CORS)) res.setHeader(k, v);
    const server = sdk(m), transport = new StreamableHTTPServerTransport({ enableJsonResponse: true });
    res.on("close", () => void server.close());
    await server.connect(transport);
    await transport.handleRequest(req, res, msg);
  };
}
