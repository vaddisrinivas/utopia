// After `expo export -p web`: lists every built file in dist/sw.js so the installed web app
// works offline from the first visit, and versions its cache so each release replaces the last.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { writeWellKnown } from "./well-known.mjs";

const dist = process.argv[2] ?? "dist";
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
const files = [...["_expo", "assets"].flatMap((d) => walk(join(dist, d))).map((f) => relative(dist, f).split(sep).join("/")), ...["game-frame.html", "embed.html", "embed.js", "editor/index.html"].filter((f) => existsSync(join(dist, f)))].sort(); // game-frame.html: the empty page sealed games run in (src/games/Frame.dom.tsx)
for (const f of ["editor/index.html", "embed.html"]) if (!existsSync(join(dist, f))) throw new Error(`dist/${f} is missing: run \`npm run build:editor\` before \`expo export\` (without it the Notes body editor and embedded pages show nothing)`);
const version = createHash("sha256").update(files.join("\n")).update(readFileSync(join(dist, "index.html"))).digest("hex").slice(0, 12);
const appVersion = JSON.parse(readFileSync("app.json", "utf8")).expo.version; // the Mac app takes no hosted build older than itself (desktop/mac/site.swift)
const sw = join(dist, "sw.js"), html = join(dist, "index.html");
// the page loads sw.js?v=<version>: a fresh URL each release, so no CDN or browser cache can hand back an old one
// Content policy: scripts and workers only from this site, no plugins, no <base> tricks. Images, media, frames and fetches may use any https host because
// the renderer already limits them to each app's declared hosts (an app's list is not known at build time); Lottie animations on the web need 'unsafe-eval' (the dotLottie player), which is NOT allowed: they stay blank on web until that player is swapped; style-src needs inline for react-native-web's style tags; connect-src also allows a relay on localhost (plain http), which sync and the e2e checks use.
// 'wasm-unsafe-eval' compiles WebAssembly only (no eval of strings): the barcode polyfill's wasm, bundled with the build (packages/native/zxing.web.ts), where the browser has no BarcodeDetector.
// The one outside script is Google's sign-in (exactly that URL), loaded only when someone connects Google Drive (packages/runtime/session/drive.ts); its window and frames are https, already allowed.
// manifest-src data:: shown as one app, the page's install manifest is made on the device (packages/device/solo.ts); without it the browser refuses that manifest.
const csp = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://accounts.google.com/gsi/client; object-src 'none'; base-uri 'self'; form-action 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data: blob:; media-src 'self' https: data: blob:; font-src 'self' data:; frame-src 'self' https:; connect-src 'self' https: wss: http://localhost:* http://127.0.0.1:* ws://localhost:* data: blob:; worker-src 'self' blob:; manifest-src 'self' data:";
// First paint without waiting for any script (ADR 0083): scripts/splash.html is an inline SVG that draws Utopia (horizon, mountains, towers, lake, emblem, wordmark) with CSS only, no request; public/splash.js adds `loaded` (bundle in) and `done` (first screen drawn, and on a session's first load the drawing has finished: fade out). The page's colour still follows the device; the CSP needs nothing new.
const base = ((existsSync("app.json") && JSON.parse(readFileSync("app.json", "utf8")).expo?.experiments?.baseUrl) || "").replace(/\/+$/, "");
const [first, mark] = (([, st, body]) => [st, body])(readFileSync("scripts/splash.html", "utf8").match(/^(<style>[\s\S]*?<\/style>)\n([\s\S]*?)\s*$/));
const pre = `<style>html,body{background:#0b0f17}@media (prefers-color-scheme:light){html,body{background:#f4f6fa}}</style>`;
// Chrome caches icons by URL: every icon URL carries ?v=<hash of the icon files>, so a new icon reaches existing users with the release
const iconHash = createHash("sha256").update(["favicon.ico", "icon-180.png", "icon-192.png", "icon-512.png", "icon-512-maskable.png"].map((f) => (existsSync(join(dist, f)) ? readFileSync(join(dist, f)) : "")).join("|")).digest("hex").slice(0, 8);
const icons = `<link rel="icon" href="${base}/favicon.ico?v=${iconHash}"/><link rel="apple-touch-icon" href="${base}/icon-180.png?v=${iconHash}"/>`;
// The charset comes within the first 1024 bytes, where a browser looks for it: the scripts hold real letters, not codes (metro.config.js), and are read as the page is
writeFileSync(html, readFileSync(html, "utf8").replace(/<meta charset="utf-8" ?\/?>\s*/i, "").replace(/<script src="([^"]*\/__common-[^"]*)" defer>/, '<script data-lazy-common src="$1" type="text/lazy">').replace(/<link rel="(?:shortcut )?icon"[^>]*>/, "").replace("<head>", `<head><meta http-equiv="Content-Security-Policy" content="${csp}"/><meta charset="utf-8"/>${pre}${first}${icons}`).replace("</head>", `<meta name="utopia-version" content="${appVersion}"/><meta name="utopia-build" content="${version}"/></head>`).replace('<div id="root"></div>', `${mark}<div id="root"></div><script src="${base}/splash.js"></script>`));
const out = readFileSync(sw, "utf8").replace("const FILES = [];", `const FILES = ${JSON.stringify(files)};`).replace('"utopia-dev"', `"utopia-${version}"`);
if (!out.includes(version)) throw new Error("sw.js placeholders not found");
writeFileSync(sw, out);
console.log(`sw.js: ${files.length} files, cache utopia-${version}`);

// Who this build is (brand.json, docs/guide/fork.md): the installed app's name, and the custom domain GitHub Pages serves it on (none: <owner>.github.io/<repo>)
const brand = JSON.parse(readFileSync("brand.json", "utf8")), mf = join(dist, "manifest.webmanifest");
if (existsSync(mf)) { const m = JSON.parse(readFileSync(mf, "utf8")); writeFileSync(mf, JSON.stringify({ ...m, name: brand.name, short_name: brand.name, icons: m.icons?.map((i) => ({ ...i, src: `${i.src}?v=${iconHash}` })) }, null, 2)); }
// what release.sh asks the live site: the version is otherwise only inside hashed bundles
writeFileSync(join(dist, "version.json"), JSON.stringify({ version: appVersion }) + "\n");
if (brand.domain) writeFileSync(join(dist, "CNAME"), `${brand.domain}\n`);
else rmSync(join(dist, "CNAME"), { force: true });
writeWellKnown(dist, brand.id, process.env); // app links, once the signer is named
