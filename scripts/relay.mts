// Sync relay: tsx scripts/relay.mts [port=8787] [dir=relay-data]
// Stores one encrypted blob per space with a revision number. It can't read anything: no keys ever reach it.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";

const port = Number(process.argv[2] ?? 8787), dir = process.env.RELAY_DIR ?? process.argv[3] ?? "relay-data", MAX = 8 << 20;
mkdirSync(dir, { recursive: true });
const file = (id: string) => `${dir}/${id}.json`;
const load = (id: string) => { try { return JSON.parse(readFileSync(file(id), "utf8")); } catch { return { rev: 0 }; } };

export const relay = createServer((req, res) => {
  const send = (code: number, body: unknown) => (res.writeHead(code, { "content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-methods": "GET,PUT,OPTIONS", "access-control-allow-headers": "content-type" }), res.end(JSON.stringify(body)));
  const id = /^\/s\/([0-9a-f]{32})$/.exec(req.url ?? "")?.[1];
  if (req.method === "OPTIONS") return send(204, null);
  if (!id) return send(404, { error: "not found" });
  if (req.method === "GET") return send(200, load(id));
  if (req.method !== "PUT") return send(405, { error: "method" });
  let body = "";
  req.on("data", (c) => (body += c, body.length > MAX && req.destroy()));
  req.on("end", () => {
    try {
      const { rev, blob } = JSON.parse(body);
      if (typeof blob !== "string" || !/^[0-9a-f]+$/.test(blob)) return send(400, { error: "blob" });
      const cur = load(id);
      if (rev !== cur.rev) return send(409, cur); // someone synced first: merge and retry
      writeFileSync(file(id), JSON.stringify({ rev: cur.rev + 1, blob }));
      send(200, { rev: cur.rev + 1 });
    } catch {
      send(400, { error: "json" });
    }
  });
});
if (process.argv[1]?.endsWith("relay.mts")) relay.listen(port, () => console.log(`relay on :${port}, storing ciphertext in ${dir}/`));
