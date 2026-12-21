// Regenerates packages/<pkg>/README.md from package.json, the pkg-graph edges and the real importers.
// Run: npx tsx scripts/pkg-readme.mts   (add --check to fail when a README is out of date)
import { readdirSync, readFileSync, writeFileSync, existsSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { edges, walk } from "./pkg-graph.mjs";

const root = process.cwd();
const pk = join(root, "packages");
const SKIP_DIR = /(?:^|\/)(?:node_modules|golden|\.claude|dist|ios|android)(?:\/|$)/;
const IMPORT = /(?:from\s+|import\s*\(\s*|require\s*\(\s*|import\s+)["'](\.[^"']*|@utopia\/[^"']*)["']/g;
const strip = (p: string) => p.replace(/\.(?:[cm]?[jt]sx?|json|css|ya?ml)$/, "").replace(/\/index$/, "");

// One or two lines of purpose per package (the one hand-written part; everything else is derived).
const PURPOSE: Record<string, string> = {
  ai: "Assistant layer: model providers, agent and intent handling, prompts, skills and generated-app evaluation.",
  blocks: "Block (component) implementations and the rendering helpers the renderer composes.",
  capabilities: "Building-block manifests (packages/capabilities/<name>/manifest.ts) and the generated registry the shell reads.",
  connectors: "Connector plugins (signed data packages) and the connector list the host loads; no built-ins.",
  device: "Device shell services: device API, app lock, modes, first run, bundles, restore and platform glue.",
  docs: "Generated documentation content bundle (content.gen.ts) shipped with the app.",
  drime: "Drime cloud client and store: REST client typed from openapi.yaml.",
  editor: "Rich-text/page editor: block model, Notion block conversion, web view and host protocol.",
  forge: "Pure transforms behind generated apps: the collection pattern, play specs (story, quest) and the devkit.",
  import: "Importers that turn external files and formats into Utopia data and apps.",
  kit: "Pure, framework-free UI kit: component registry and the pure helpers behind it.",
  metrics: "Local, opt-in usage metrics: schema, counters and export; nothing leaves the device.",
  native: "Native op registry and per-platform implementations of device operations.",
  net: "Network and egress layer: fetch guard and policy, logging, secrets, push, RTC/signalling, LAN and transfers.",
  obs: "Per-app observability, off by default: local logs, crashes and a scrubbed one-tap report.",
  profiles: "Runtime profile data (JSON) validated against the profile schema.",
  runner: "Self-hosted always-on runner: schedules, connector polls, webhooks, push and pipelines.",
  runtime: "App runtime: state, actions, expressions, workflows and the op engine.",
  scene: "The one scene format: types, validator, spatial and audio helpers and adapters for thin AR/WebXR/2D viewers.",
  sdk: "Typed TypeScript SDK that compiles to the app JSON, plus validate and decompile.",
  search: "On-device search: sharded minisearch index with hash embeddings and a worker.",
  spec: "Spec and format definitions: types, schemas and the .utopia.json format.",
  sync: "End-to-end-encrypted sync: snapshots, merge, device ring, mailbox and jobs.",
  tools: "Assistant tool definitions and the registry that exposes them.",
  types: "JSON Schemas for the built-in record types (contact, event, note, place, task).",
  util: "Small dependency-free helpers shared by several packages (ids, platform, rules, lazy libs).",
  wasm: "WebAssembly engine loader and worker, with web and native variants.",
};

const SEAM = /^export\s+(?:async\s+)?(?:function|const|let)\s+((?:set|configure|register|install|inject|use|with)[A-Z]\w*)/gm;
const VARIANT = /\.(?:web|native|ios|android|node)\.[cm]?[jt]sx?$/;

const pkgs = readdirSync(pk).filter((d) => existsSync(join(pk, d, "package.json"))).sort();
const graph = edges(root) as Map<string, Map<string, number>>;
const files = ["src", "scripts", "test", "packages", "apps", "app.config.ts"]
  .map((p) => join(root, p))
  .filter(existsSync)
  .flatMap((p) => (statSync(p).isDirectory() ? (walk(p) as string[]) : [p]))
  .filter((f) => !SKIP_DIR.test(relative(root, f).split(sep).join("/")));

// importers[pkg] = Map<module path inside pkg, Set<importing file>>
const importers = new Map<string, Map<string, Set<string>>>();
for (const f of files) {
  const rf = relative(root, f).split(sep).join("/");
  const own = rf.startsWith("packages/") ? rf.split("/")[1] : "";
  for (const m of readFileSync(f, "utf8").matchAll(IMPORT)) {
    let pkg: string, path: string;
    if (m[1].startsWith("@utopia/")) [, pkg, path = ""] = m[1].match(/^@utopia\/([^/]+)\/?(.*)$/)!;
    else {
      const rel = relative(root, resolve(f, "..", m[1])).split(sep).join("/");
      const mm = rel.match(/^packages\/([^/]+)\/?(.*)$/);
      if (!mm) continue;
      [, pkg, path] = mm;
    }
    if (pkg === own) continue;
    const byPath = importers.get(pkg) ?? new Map();
    importers.set(pkg, byPath);
    const set = byPath.get(strip(path)) ?? new Set();
    byPath.set(strip(path), set.add(rf));
  }
}

const list = (xs: string[], none = "none") => (xs.length ? xs.map((x) => `\`${x}\``).join(", ") : none);
const out: Record<string, string> = {};
for (const pkg of pkgs) {
  const dir = join(pk, pkg);
  const own = walk(dir).map((f: string) => relative(dir, f).split(sep).join("/"));
  const surface = [...(importers.get(pkg) ?? new Map())]
    .map(([p, s]) => ({ p: p || "(package root)", n: s.size, ext: [...s].some((x) => !x.startsWith("test/")) }))
    .sort((a, b) => b.n - a.n || a.p.localeCompare(b.p));
  const shown = surface.slice(0, 12);
  const uses = [...(graph.get(pkg)?.keys() ?? [])].filter((t) => existsSync(join(pk, t, "package.json"))).sort();
  const usedBy = [...graph].filter(([, m]) => m.has(pkg)).map(([f]) => f).filter((f) => f === "src" || existsSync(join(pk, f, "package.json"))).sort();
  const seams = own.filter((f: string) => /\.[cm]?[jt]sx?$/.test(f) && !f.endsWith(".d.ts")).flatMap((f: string) => [...readFileSync(join(dir, f), "utf8").matchAll(SEAM)].map((m) => `${m[1]} (${f})`)).sort();
  const variants = own.filter((f: string) => VARIANT.test(f)).sort();
  const gen = own.filter((f: string) => /\.gen\.[cm]?[jt]s$/.test(f)).sort();
  const lines = [
    `# @utopia/${pkg}`,
    "",
    PURPOSE[pkg] ?? "",
    "",
    "## Public surface",
    "",
    `Modules other packages, \`src/\`, scripts or tests import (\`@utopia/${pkg}/<path>\`, importer count):`,
    "",
    ...(shown.length ? shown.map((s) => `- \`${s.p}\` (${s.n}${s.ext ? "" : ", tests only"})`) : ["- none imported from outside"]),
    ...(surface.length > shown.length ? [`- … ${surface.length - shown.length} more`] : []),
    "",
    "## Dependencies",
    "",
    `- Imports: ${list(uses)}`,
    `- Imported by: ${list(usedBy)}`,
    "",
    "## Injected / ported",
    "",
    `- Injection seams (exported setters/registrars): ${list(seams.slice(0, 8), "none")}${seams.length > 8 ? ` … ${seams.length - 8} more` : ""}`,
    `- Platform variants: ${list(variants)}`,
    ...(gen.length ? [`- Generated, do not edit: ${list(gen)}`] : []),
    "",
    "_Generated by `scripts/pkg-readme.mts`; edit the script, not this file._",
    "",
  ];
  out[pkg] = lines.join("\n");
}

const check = process.argv.includes("--check");
let stale = 0;
for (const [pkg, text] of Object.entries(out)) {
  const f = join(pk, pkg, "README.md");
  if (existsSync(f) && !readFileSync(f, "utf8").includes("Generated by `scripts/pkg-readme.mts`")) continue; // hand-written (runner) stays
  if (check) {
    if (!existsSync(f) || readFileSync(f, "utf8") !== text) { stale++; console.error(`stale: packages/${pkg}/README.md`); }
  } else if (!existsSync(f) || readFileSync(f, "utf8") !== text) writeFileSync(f, text);
}
if (check && stale) process.exit(1);
