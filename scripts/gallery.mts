// The template gallery and playground (RELEASE-2.7 §20): `tsx scripts/gallery.mts [dist=dist]` writes dist/gallery/: an index (categories + search), one page per short template, Workspace template and real app
// (title, description, what it holds, short YAML, Open/Remix, Share by WhatsApp and QR), a playground, plus dist/sitemap.xml and a Templates section in dist/llms.txt. Static; nothing is sent anywhere.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { build } from "esbuild";
import QRCode from "qrcode";
import { openHash } from "../packages/device/link";
import { parseText, toYaml } from "../packages/blocks/yaml";
import { previewHtml, run } from "../packages/blocks/playground";
import { shortOf } from "../packages/blocks/shortForm";
import { extract, whyNot, type Blueprint } from "../packages/blocks/workspaceTemplate";

type J = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export type Item = { slug: string; kind: "short" | "workspace" | "app"; name: string; about: string; category: string; yaml?: string; bp?: Blueprint; open: string; /** an old id now served by a Workspace template: a page that redirects there, no card */ to?: string };
const dist = process.argv[2] ?? "dist";
const brand = JSON.parse(readFileSync("brand.json", "utf8")) as { name: string; domain?: string };
const base = ((existsSync("app.json") && JSON.parse(readFileSync("app.json", "utf8")).expo?.experiments?.baseUrl) || "").replace(/\/+$/, "");
const site = brand.domain ? `https://${brand.domain}${base}` : "";
const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const files = (dir: string, end: string) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(end)).sort() : []).map((f) => join(dir, f));

/** A full app as a gallery entry: its lists as a blueprint when it is a plain record app, and that as short YAML. */
const fromApp = (app: J): Pick<Item, "bp" | "yaml"> => {
  try { if (whyNot(app)) return {}; const bp = extract(app); return { bp, yaml: toYaml(shortOf(bp)) }; } catch { return {}; }
};

export function items(): Item[] {
  const out: Item[] = [];
  for (const f of files("templates/short", ".yaml")) { // short templates: the YAML is the source
    const yaml = readFileSync(f, "utf8"), r = run(yaml);
    if (!r.ok) throw new Error(`${f}: ${r.line}:${r.col} ${r.message}`);
    const u = r.app.utopia as J;
    out.push({ slug: `short-${f.replace(/^.*\//, "").replace(/\.utopia\.yaml$/, "")}`, kind: "short", name: String(r.app.name), about: String(r.app.description || u.tip || ""), category: String(u.category ?? "Templates"), yaml, bp: r.blueprint, open: `${base}/open${openHash(r.app)}` });
  }
  for (const f of files("templates/workspace", ".utopia.json")) { // Workspace templates: a full app each; Open carries it in the link
    const app = JSON.parse(readFileSync(f, "utf8")) as J;
    out.push({ slug: `workspace-${app.utopia.id}`, kind: "workspace", name: app.name, about: app.description ?? "", category: "Workspace templates", ...fromApp(app), open: `${base}/open${openHash(app)}` });
  }
  const alias = JSON.parse(readFileSync("templates/workspace/aliases.json", "utf8")) as Record<string, { template: string }>;
  for (const f of files("apps", ".utopia.json")) { // real apps: the web app opens them from its built-in catalog
    const app = JSON.parse(readFileSync(f, "utf8")) as J;
    if (alias[app.utopia.id]) { out.push({ slug: `app-${app.utopia.id}`, kind: "app", name: app.name, about: app.description ?? "", category: "", open: "", to: `workspace-${alias[app.utopia.id]!.template}` }); continue; }
    out.push({ slug: `app-${app.utopia.id}`, kind: "app", name: app.name, about: app.description ?? "", category: String(app.utopia.category ?? "Apps"), ...fromApp(app), open: `${base}/app/${app.utopia.id}` });
  }
  return out;
}

const CSS = `:root{color-scheme:light dark;--bg:#fff;--fg:#1c1b1f;--mut:#6b6872;--line:#e4e1ea;--acc:#5c4bd6}@media(prefers-color-scheme:dark){:root{--bg:#141318;--fg:#eceaf1;--mut:#a09cab;--line:#2c2a33;--acc:#a99bff}}
*{box-sizing:border-box}body{margin:0;font:16px/1.5 system-ui,sans-serif;background:var(--bg);color:var(--fg)}main,header{max-width:60rem;margin:0 auto;padding:1rem}header{display:flex;gap:1rem;align-items:center;border-bottom:1px solid var(--line)}header a{color:var(--fg);text-decoration:none}header .b{font-weight:700;margin-right:auto}
a{color:var(--acc)}h1{margin:.5rem 0}input,textarea{width:100%;font:inherit;padding:.6rem;border:1px solid var(--line);border-radius:.5rem;background:var(--bg);color:var(--fg)}textarea{font:14px/1.4 ui-monospace,monospace;min-height:28rem}
.cats{display:flex;flex-wrap:wrap;gap:.4rem;margin:.8rem 0}.cat,.chip{border:1px solid var(--line);border-radius:2rem;padding:.2rem .7rem;background:none;color:var(--fg);font:inherit;font-size:.85rem;cursor:pointer}.cat.on{background:var(--acc);color:#fff;border-color:var(--acc)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(15rem,1fr));gap:.8rem}.card{border:1px solid var(--line);border-radius:.8rem;padding:.8rem;display:block;color:inherit;text-decoration:none}.card[hidden]{display:none}.card b{display:block}.card small,.mut{color:var(--mut)}
.btn{display:inline-block;padding:.55rem 1rem;border-radius:.6rem;background:var(--acc);color:#fff;text-decoration:none;margin:.2rem .3rem .2rem 0}.btn.alt{background:none;color:var(--acc);border:1px solid var(--acc)}
table{border-collapse:collapse;width:100%;font-size:.9rem}th,td{border-bottom:1px solid var(--line);padding:.35rem .5rem;text-align:left}pre{overflow:auto;padding:1rem;border:1px solid var(--line);border-radius:.6rem;font-size:.85rem}.pv h3{margin-bottom:.3rem}.pv small{font-weight:400;color:var(--mut)}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:1rem}@media(max-width:44rem){.cols{grid-template-columns:1fr}}#err{color:#c62828;font-family:ui-monospace,monospace;padding:.5rem;border:1px solid #c62828;border-radius:.5rem}#err[hidden]{display:none}.qr svg{width:9rem;height:9rem;background:#fff;padding:.3rem;border-radius:.4rem}`;

const page = (path: string, title: string, about: string, body: string, script = true) => {
  const url = site ? `${site}/${path}` : "", t = `${title} · ${brand.name}`;
  const meta = [["description", about], ["og:type", "website"], ["og:site_name", brand.name], ["og:title", t], ["og:description", about], ...(url ? [["og:url", url]] : []), ["twitter:card", "summary"], ["twitter:title", t], ["twitter:description", about]]
    .map(([k, v]) => `<meta ${k!.startsWith("og:") ? "property" : "name"}="${k}" content="${esc(v)}">`).join("");
  const f = join(dist, `${path}.html`);
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, `<!doctype html><html lang="en" data-base="${esc(base)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(t)}</title>${meta}${url ? `<link rel="canonical" href="${esc(url)}">` : ""}<link rel="stylesheet" href="${base}/gallery/gallery.css"></head><body><header><a class="b" href="${base}/gallery/">${esc(brand.name)} Gallery</a><a href="${base}/gallery/">Templates</a><a href="${base}/gallery/playground">Playground</a><a href="${base}/">Open the app</a></header><main>${body}</main>${script ? `<script src="${base}/gallery/gallery.js" defer></script>` : ""}</body></html>`);
  return url || `/${path}`;
};

const itemPage = async (i: Item) => {
  const path = `gallery/t/${i.slug}`;
  if (i.to) { // an old id: search engines and old links land on the template that replaced it
    const to = `${base}/gallery/t/${i.to}`, f = join(dist, `${path}.html`);
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(i.name)} · ${esc(brand.name)}</title><meta name="robots" content="noindex"><link rel="canonical" href="${esc(site + to.slice(base.length))}"><meta http-equiv="refresh" content="0;url=${esc(to)}"></head><body><a href="${esc(to)}">${esc(i.name)} is now a template</a></body></html>`);
    return "";
  }
  const here = site ? `${site}/${path}` : `${base}/${path}`;
  const qr: string = await QRCode.toString(here, { type: "svg", margin: 1 });
  const wa = `https://wa.me/?text=${encodeURIComponent(`${i.name}: ${here}`)}`;
  return page(path, i.name, i.about || `${i.name}, an app for ${brand.name}.`, `<p class="mut"><a href="${base}/gallery/">Templates</a> › ${esc(i.category)}</p><h1>${esc(i.name)}</h1>${i.about ? `<p>${esc(i.about)}</p>` : ""}
<p><a class="btn" href="${esc(i.open)}">Open / Remix</a>${i.yaml && i.yaml.length < 6000 ? `<a class="btn alt" href="${base}/gallery/playground#src=${encodeURIComponent(i.yaml)}">Edit in playground</a>` : ""}</p>
${i.bp ? previewHtml(i.bp) : `<p class="mut">This one is more than lists, so it has no table preview. Open it to see it.</p>`}
${i.yaml ? `<h2>Short form</h2><pre>${esc(i.yaml)}</pre>` : ""}
<h2>Share</h2><p><a class="btn alt" href="${esc(wa)}">Share on WhatsApp</a></p><div class="qr" role="img" aria-label="QR code for this page">${qr}</div>`, false);
};

export async function gallery() {
  const all = items(), cats = [...new Set(all.filter((i) => !i.to).map((i) => i.category))].sort();
  mkdirSync(join(dist, "gallery"), { recursive: true });
  const urls = [`${base}/gallery/`, `${base}/gallery/playground`];
  for (const i of all) { const u = await itemPage(i); if (u) urls.push(u); }
  const seen = new Set<string>(); // one card per thing: a real app wins over a short template of the same name
  const cards = all.filter((i) => !i.to).sort((a, b) => +(a.kind === "short") - +(b.kind === "short")).filter((i) => { const k = i.name.toLowerCase(); return !seen.has(k) && !!seen.add(k); });
  const tpl = new Set(all.filter((i) => !i.to && i.kind !== "app").map((i) => i.name.toLowerCase())); // first page: apps that also have a template, then the rest, a category at a time
  const rank = new Map<string, number>();
  const lead = [...cards].sort((a, b) => +!tpl.has(a.name.toLowerCase()) - +!tpl.has(b.name.toLowerCase()) || a.name.localeCompare(b.name)).map((i) => { const r = rank.get(i.category) ?? 0; rank.set(i.category, r + 1); return { i, r: tpl.has(i.name.toLowerCase()) ? -1 : r }; }).sort((a, b) => a.r - b.r).map((x) => x.i);
  const FIRST = 250; // the page lists this many; the rest load from cards.json so the index stays light and search still covers all
  const card = (i: Item) => `<a class="card" href="${base}/gallery/t/${i.slug}" data-cat="${esc(i.category)}" data-q="${esc(`${i.name} ${i.about} ${i.category} ${i.kind}`.toLowerCase())}"><b>${esc(i.name)}</b><small>${esc(i.category)}</small>${i.about ? `<br>${esc(i.about.slice(0, 100))}` : ""}</a>`;
  page("gallery/index", `Templates and apps`, `${cards.length} templates and apps for ${brand.name}: open one, remix it, or write your own in the playground.`, `<h1>Templates and apps</h1><p class="mut">Open one, change it, share it. Or <a href="${base}/gallery/playground">write your own</a>.</p>
<input id="q" type="search" placeholder="Search ${cards.length} templates and apps" aria-label="Search"><div class="cats"><button class="cat on" data-cat="">All</button>${cats.map((c) => `<button class="cat" data-cat="${esc(c)}">${esc(c)}</button>`).join("")}</div><p id="count" class="mut"></p><div class="grid">${lead.slice(0, FIRST).map(card).join("")}</div>`);
  writeFileSync(join(dist, "gallery/cards.json"), JSON.stringify(lead.slice(FIRST).map(card)));
  writeFileSync(join(dist, "gallery/gallery.css"), CSS);
  const start = readFileSync("templates/short/habits.utopia.yaml", "utf8");
  page("gallery/playground", "Playground", `Write a short app in YAML and see it live. Errors say the line and column. Open it in ${brand.name} or share it.`, `<h1>Playground</h1><p class="mut">Lists, fields and a few actions. Everything else is filled in.</p>
<div class="cols"><div><textarea id="src" spellcheck="false" aria-label="Short YAML">${esc(start)}</textarea></div><div><div id="err" role="alert" hidden></div><div id="out"></div><p><a id="open" class="btn" href="#">Open / Remix</a><a id="wa" class="btn alt" href="#">Share on WhatsApp</a></p></div></div>`);
  await build({ entryPoints: ["scripts/gallery-client.ts"], bundle: true, minify: true, format: "iife", target: "es2020", platform: "browser", outfile: join(dist, "gallery/gallery.js"), logLevel: "error", define: { "process.env.NODE_ENV": '"production"' } });
  // sitemap.xml and llms.txt: the gallery pages join what the build already wrote
  const loc = (u: string) => (u.startsWith("http") ? u : `${site || ""}${u}`);
  writeFileSync(join(dist, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[...new Set(urls)].map((u) => `<url><loc>${esc(loc(u))}</loc></url>`).join("\n")}\n</urlset>\n`);
  const llms = join(dist, "llms.txt");
  if (existsSync(llms)) {
    const old = readFileSync(llms, "utf8").replace(/\n## Templates[\s\S]*$/, "").trimEnd();
    const rest = all.filter((i) => i.kind !== "app" && !i.to), fam = new Map<string, Item[]>();
    for (const i of rest) fam.set(i.category, [...(fam.get(i.category) ?? []), i]);
    const lines = [...fam].sort(([x], [y]) => x.localeCompare(y)).map(([c, v]) => `- ${c} (${v.length}): ${v.slice(0, 3).map((i) => `[${i.name}](${site}/gallery/t/${i.slug})`).join(", ")}`);
    writeFileSync(llms, `${old}\n\n## Templates\n\n- [Gallery](${site}/gallery/): ${rest.length} templates and ${all.filter((i) => i.kind === "app" && !i.to).length} apps to open or remix, by category with three examples each; every page is in ${site}/sitemap.xml; [Playground](${site}/gallery/playground)\n${lines.join("\n")}\n`);
  }
  console.log(`gallery: ${all.length} pages (${all.filter((i) => i.kind === "short").length} short, ${all.filter((i) => i.kind === "workspace").length} workspace, ${all.filter((i) => i.kind === "app").length} apps), playground, sitemap`);
  return all;
}
if (process.argv[1]?.endsWith("gallery.mts")) await gallery();
