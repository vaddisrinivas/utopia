// After `expo export -p web`: lists every built file in dist/sw.js so the installed web app
// works offline from the first visit, and versions its cache so each release replaces the last.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

const dist = process.argv[2] ?? "dist";
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
const files = [...["_expo", "assets"].flatMap((d) => walk(join(dist, d))).map((f) => relative(dist, f).split(sep).join("/")), ...["game-frame.html", "editor/index.html"].filter((f) => existsSync(join(dist, f)))].sort(); // game-frame.html: the empty page sealed games run in (src/games/Frame.dom.tsx)
const version = createHash("sha256").update(files.join("\n")).update(readFileSync(join(dist, "index.html"))).digest("hex").slice(0, 12);
const sw = join(dist, "sw.js"), html = join(dist, "index.html");
// the page loads sw.js?v=<version>: a fresh URL each release, so no CDN or browser cache can hand back an old one
// Content policy: scripts and workers only from this site, no plugins, no <base> tricks. Images, media, frames and fetches may use any https host because
// the renderer already limits them to each app's declared hosts (an app's list is not known at build time); Lottie animations on the web need 'unsafe-eval' (the dotLottie player), which is NOT allowed: they stay blank on web until that player is swapped; style-src needs inline for react-native-web's style tags; connect-src also allows a relay on localhost (plain http), which sync and the e2e checks use.
// 'wasm-unsafe-eval' compiles WebAssembly only (no eval of strings): the barcode polyfill's wasm, bundled with the build (packages/native/zxing.web.ts), where the browser has no BarcodeDetector.
// The one outside script is Google's sign-in (exactly that URL), loaded only when someone connects Google Drive (packages/sync/drive.ts); its window and frames are https, already allowed.
// manifest-src data:: shown as one app, the page's install manifest is made on the device (packages/device/solo.ts); without it the browser refuses that manifest.
const csp = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://accounts.google.com/gsi/client; object-src 'none'; base-uri 'self'; form-action 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data: blob:; media-src 'self' https: data: blob:; font-src 'self' data:; frame-src 'self' https:; connect-src 'self' https: wss: http://localhost:* http://127.0.0.1:* ws://localhost:* data: blob:; worker-src 'self' blob:; manifest-src 'self' data:";
// First paint without waiting for any script (ADR 0063): the page's own colour (dark or light, as the device prefers) and a small mark in the root, which React replaces when Home draws.
const first = `<style>html,body{background:#0b0f17}@media (prefers-color-scheme:light){html,body{background:#f4f6fa}}#boot{position:fixed;inset:0;display:flex;align-items:center;justify-content:center}#boot svg{width:48px;height:48px;opacity:.9;animation:boot 1.2s ease-in-out infinite alternate}@keyframes boot{from{opacity:.35}to{opacity:.9}}@media (prefers-reduced-motion:reduce){#boot svg{animation:none}}</style>`;
const mark = `<div id="boot" role="status" aria-label="Loading"><svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="20" fill="none" stroke="#7c9cff" stroke-width="4"/><circle cx="24" cy="24" r="7" fill="#7c9cff"/></svg></div>`;
writeFileSync(html, readFileSync(html, "utf8").replace(/<script src="([^"]*\/__common-[^"]*)" defer>/, '<script data-lazy-common src="$1" type="text/lazy">').replace("<head>", `<head><meta http-equiv="Content-Security-Policy" content="${csp}"/>${first}`).replace("</head>", `<meta name="utopia-build" content="${version}"/></head>`).replace('<div id="root"></div>', `<div id="root">${mark}</div>`));
const out = readFileSync(sw, "utf8").replace("const FILES = [];", `const FILES = ${JSON.stringify(files)};`).replace('"utopia-dev"', `"utopia-${version}"`);
if (!out.includes(version)) throw new Error("sw.js placeholders not found");
writeFileSync(sw, out);
console.log(`sw.js: ${files.length} files, cache utopia-${version}`);

// Who this build is (brand.json, docs/guide/fork.md): the installed app's name, and the custom domain GitHub Pages serves it on (none: <owner>.github.io/<repo>)
const brand = JSON.parse(readFileSync("brand.json", "utf8")), mf = join(dist, "manifest.webmanifest");
if (existsSync(mf)) writeFileSync(mf, JSON.stringify({ ...JSON.parse(readFileSync(mf, "utf8")), name: brand.name, short_name: brand.name }, null, 2));
if (brand.domain) writeFileSync(join(dist, "CNAME"), `${brand.domain}\n`);
else rmSync(join(dist, "CNAME"), { force: true });
