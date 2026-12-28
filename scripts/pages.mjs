// After pwa.mjs: writes dist/app/<id>.html for every catalog app and one page per shell route, so GitHub Pages
// answers those URLs with 200 (a file, not a folder: /app/x/ would redirect and change the route) and links unfurl with the app's name. Each page is dist/index.html (same CSP meta and
// utopia-build meta, same scripts) with only the title and share tags changed. They stay out of sw.js's file list.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const dist = process.argv[2] ?? "dist";
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const shell = readFileSync(join(dist, "index.html"), "utf8");
if (!shell.includes("</head>")) throw new Error("index.html has no </head>");
// the site root: https://<CNAME><baseUrl>; no og:url when there is no CNAME
const brand = JSON.parse(readFileSync("brand.json", "utf8")), NAME = brand.name; // who this build is (docs/guide/fork.md)
const cname = brand.domain;
const base = ((existsSync("app.json") && JSON.parse(readFileSync("app.json", "utf8")).expo?.experiments?.baseUrl) || "").replace(/\/+$/, "");
const site = cname ? `https://${cname}${base}` : "";

const page = (path, title, description) => {
  const tags = [
    ["description", description], ["og:type", "website"], ["og:site_name", NAME], ["og:title", title], ["og:description", description],
    ...(site ? [["og:url", `${site}/${path}`]] : []), ["twitter:card", "summary"], ["twitter:title", title], ["twitter:description", description],
  ].map(([k, v]) => `<meta ${k.startsWith("og:") ? "property" : "name"}="${k}" content="${esc(v)}"/>`).join("");
  const head = shell.replace(/<title>[\s\S]*?<\/title>/, "").replace(/<meta (?:name|property)="(?:description|og:[^"]*|twitter:[^"]*)"[^>]*>/g, "");
  return head.replace("</head>", () => `<title>${esc(title)}</title>${tags}</head>`); // a function: "$&" in a name stays text
};

const write = (path, title, description) => {
  const f = join(dist, `${path}.html`);
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, page(path, title, description));
};

const routes = {
  settings: [`Settings`, `Your apps, data and permissions in ${NAME}.`],
  discover: [`Discover`, `Find and add apps to ${NAME}.`],
  create: [`Create`, `Make your own app in ${NAME}.`],
  inbox: [`Inbox`, `Your ${NAME} inbox.`],
  chat: [`Ask`, `Ask questions across your apps' data.`],
  data: [`Your data`, `What each app shares and reads, and the workflows between them.`],
  scan: [`Scan`, `Scan a code to open or add an app in ${NAME}.`],
  open: [`Open`, `Open an app from a link in ${NAME}.`],
  join: [`Join`, `Join a shared app or group in ${NAME}.`],
  share: [`Share`, `Share an app or data from ${NAME}.`],
};
for (const [r, [t, d]] of Object.entries(routes)) write(r, `${t} · ${NAME}`, d);

// Help (/docs): one page per guide and reference page, titled from its front matter. docs.html and docs/index.html both, since
// GitHub Pages sends /docs to /docs/ once a docs/ folder exists.
const front = (f) => Object.fromEntries((/^---\n([\s\S]*?)\n---/.exec(readFileSync(f, "utf8"))?.[1] ?? "").split("\n").map((l) => [l.slice(0, l.indexOf(":")).trim(), l.slice(l.indexOf(":") + 1).trim()]));
let d = 0;
for (const [dir, prefix] of [["docs/guide", "docs/"], ["docs/reference", "docs/reference/"]]) {
  if (!existsSync(dir)) continue;
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".md"))) {
    const slug = f.slice(0, -3), { title = slug, summary = `${NAME} help.` } = front(join(dir, f));
    if (prefix === "docs/" && slug === "index") write("docs", `Help · ${NAME}`, summary), write("docs/index", `Help · ${NAME}`, summary);
    else write(`${prefix}${slug}`, `${title} · ${NAME} Help`, summary);
    d++;
  }
}

let n = 0;
for (const cat of ["catalog", "catalog-games"].map((d) => join(dist, d, "index.json"))) { // the apps, then the games
  if (!existsSync(cat)) continue;
  for (const a of JSON.parse(readFileSync(cat, "utf8")).apps ?? []) {
    const id = a?.utopia?.id;
    if (typeof id !== "string" || !/^[a-z0-9][a-z0-9_-]*$/i.test(id)) continue; // ids become folder names
    write(`app/${id}`, `${a.name ?? id} · ${NAME}`, a.description ?? `An app for ${NAME}.`);
    n++;
  }
}
console.log(`pages: ${Object.keys(routes).length} routes, ${d} help pages, ${n} apps`);

// The contracts' schemas at the stable paths their $id names: <site>/contracts/<id>/<version>.schema.json, and the registry at <site>/contracts/index.json (npm run contracts:check keeps them current).
if (existsSync("docs/contracts")) {
  cpSync("docs/contracts", join(dist, "contracts"), { recursive: true, filter: (f) => !f.endsWith(".md") });
  cpSync("contracts/index.json", join(dist, "contracts/index.json"));
  // The older stable names of the app schema (docs/maintainer/spec-versions.md) are copies of that same file.
  const ver = JSON.parse(readFileSync("packages/spec/package.json", "utf8")).version, [maj, min] = ver.split(".");
  mkdirSync(join(dist, "spec"), { recursive: true });
  for (const name of [`v${maj}`, `v${maj}.${min}`, `v${ver}`]) cpSync(join(dist, `contracts/app.file/${ver}.schema.json`), join(dist, `spec/${name}.json`));
}
