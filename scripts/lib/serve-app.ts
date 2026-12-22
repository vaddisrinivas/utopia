// `npm run dev <file>`: serve the app file as JSON on localhost and build the /open?url= link for a web build (ADR 0106).
import { createServer, type Server } from "node:http";

/** Serves `load()` fresh on every request (a save is the next open), with CORS. Port 0 picks a free one; bound to 127.0.0.1 only. */
export function serveApp(load: () => unknown, port = 0): Promise<{ server: Server; url: string }> {
  const server = createServer((_req, res) => {
    try { res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" }).end(JSON.stringify(load())); }
    catch (e) { res.writeHead(500, { "access-control-allow-origin": "*" }).end((e as Error).message); } // error-ok: the dev page shows the reason
  });
  return new Promise((ok) => server.listen(port, "127.0.0.1", () => ok({ server, url: `http://127.0.0.1:${(server.address() as { port: number }).port}/` })));
}

/** The link that installs the served file in a web build of Utopia (default http://localhost:8081, UTOPIA_WEB overrides). */
export const openLink = (served: string, web = process.env.UTOPIA_WEB ?? "http://localhost:8081") => `${web.replace(/\/$/, "")}/open?url=${encodeURIComponent(served)}`;
