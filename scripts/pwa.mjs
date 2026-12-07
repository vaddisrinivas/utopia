// After `expo export -p web`: lists every built file in dist/sw.js so the installed web app
// works offline from the first visit, and versions its cache so each release replaces the last.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

const dist = process.argv[2] ?? "dist";
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
const files = ["_expo", "assets"].flatMap((d) => walk(join(dist, d))).map((f) => relative(dist, f).split(sep).join("/")).sort();
const version = createHash("sha256").update(files.join("\n")).update(readFileSync(join(dist, "index.html"))).digest("hex").slice(0, 12);
const sw = join(dist, "sw.js"), html = join(dist, "index.html");
// the page loads sw.js?v=<version>: a fresh URL each release, so no CDN or browser cache can hand back an old one
writeFileSync(html, readFileSync(html, "utf8").replace("</head>", `<meta name="utopia-build" content="${version}"/></head>`));
const out = readFileSync(sw, "utf8").replace("const FILES = [];", `const FILES = ${JSON.stringify(files)};`).replace('"utopia-dev"', `"utopia-${version}"`);
if (!out.includes(version)) throw new Error("sw.js placeholders not found");
writeFileSync(sw, out);
console.log(`sw.js: ${files.length} files, cache utopia-${version}`);
