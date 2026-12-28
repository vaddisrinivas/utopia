// Static server for dist/ that resolves paths as GitHub Pages does and falls back to index.html (the web app's routes): node scripts/serve.mjs [dir=dist] [port=8094]
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { brotliCompressSync, gzipSync, constants } from "node:zlib";
const [dir = "dist", port = "8094"] = process.argv.slice(2);
const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".ico": "image/x-icon", ".ttf": "font/ttf", ".svg": "image/svg+xml", ".wasm": "application/wasm", ".webmanifest": "application/manifest+json" };
// SERVE_RTT=400 SERVE_KBPS=400 makes this a slow link for everything that asks, a service worker's requests too (browser throttling only reaches the page): each answer waits the round trip, and bodies share one pipe.
const RTT = +(process.env.SERVE_RTT ?? 0), KBPS = +(process.env.SERVE_KBPS ?? 0);
let pipe = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const send = async (res, body) => {
  sent += body.length;
  if (!KBPS) return res.end(body);
  for (let i = 0; i < body.length; i += 8192) {
    const part = body.subarray(i, i + 8192), at = Math.max(Date.now(), pipe) + (part.length * 8) / KBPS; // ms: KBPS is kilobits a second
    pipe = at;
    await sleep(at - Date.now());
    if (res.destroyed) return;
    res.write(part);
  }
  res.end();
};
const packed = new Map(); // path+encoding -> compressed body: a CDN compresses text once, so does this (the speed checks in scripts/perf-measure.mts need realistic transfer sizes)
const squeeze = (f, body, enc) => { const k = `${enc}:${f}:${body.length}:${body.subarray(0, 64).toString("base64")}:${body.subarray(-64).toString("base64")}`; // a rebuilt file under the same name is a new entry
   if (!packed.has(k)) packed.set(k, enc === "br" ? brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } }) : gzipSync(body)); return packed.get(k); };
const text = new Set([".html", ".js", ".mjs", ".css", ".json", ".svg", ".webmanifest"]);
let reqs = 0, sent = 0;
createServer(async (req, res) => {
  if (req.url?.startsWith("/__stats")) { // for scripts/perf-measure.mts: what was asked for and sent since the last reset (the service worker's requests too)
    const out = JSON.stringify({ reqs, sent });
    if (req.url.includes("reset")) (reqs = 0, sent = 0);
    return res.writeHead(200, { "content-type": "application/json" }).end(out);
  }
  reqs++;
  if (RTT) await sleep(RTT);
  let path;
  try { path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname)).replace(/^(\.\.[/\\])+/, ""); } catch { return res.writeHead(400).end(); } // a malformed URL or %-escape is the client's error, not a crash
  // like GitHub Pages: the file, then <path>.html, then <path>/index.html, else the app shell (404.html is a copy of it)
  for (const f of [join(dir, path), join(dir, `${path}.html`), join(dir, path, "index.html"), join(dir, "index.html")]) {
    try {
      const body = await readFile(f);
      const ext = extname(f), accept = String(req.headers["accept-encoding"] ?? ""), enc = !text.has(ext) || body.length < 1024 ? "" : /\bbr\b/.test(accept) ? "br" : /\bgzip\b/.test(accept) ? "gzip" : "";
      res.writeHead(200, { "content-type": types[ext] ?? "application/octet-stream", ...(enc && { "content-encoding": enc, vary: "accept-encoding" }), ...(/\/_expo\/static\//.test(path) && { "cache-control": "public, max-age=31536000, immutable" }) });
      return send(res, enc ? squeeze(f, body, enc) : body);
    } catch {}
  }
  res.writeHead(404).end();
}).listen(+port, "127.0.0.1", () => console.log(`serving ${dir} on ${port}`));
