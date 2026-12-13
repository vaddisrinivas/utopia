// Static server for dist/ that resolves paths as GitHub Pages does and falls back to index.html (the web app's routes): node scripts/serve.mjs [dir=dist] [port=8094]
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
const [dir = "dist", port = "8094"] = process.argv.slice(2);
const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".ico": "image/x-icon", ".ttf": "font/ttf", ".svg": "image/svg+xml", ".wasm": "application/wasm", ".webmanifest": "application/manifest+json" };
createServer(async (req, res) => {
  let path;
  try { path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^(\.\.[/\\])+/, ""); } catch { return res.writeHead(400).end(); } // a malformed URL or %-escape is the client's error, not a crash
  // like GitHub Pages: the file, then <path>.html, then <path>/index.html, else the app shell (404.html is a copy of it)
  for (const f of [join(dir, path), join(dir, `${path}.html`), join(dir, path, "index.html"), join(dir, "index.html")]) {
    try {
      const body = await readFile(f);
      res.writeHead(200, { "content-type": types[extname(f)] ?? "application/octet-stream" });
      return res.end(body);
    } catch {}
  }
  res.writeHead(404).end();
}).listen(+port, "127.0.0.1", () => console.log(`serving ${dir} on ${port}`));
