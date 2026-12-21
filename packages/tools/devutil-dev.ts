// Code-base tools that work on picked files (or a .zip of a folder): line counts, COCOMO, LLM pack, secret scan,
// offline link check, SBOM from lockfiles, and a shell re-indenter.
import { UserError } from "@utopia/util/say";
import { unzipSync, zipSync } from "fflate";
import { file, str, type Bytes, type Inputs, type Tool } from "./kit";
import { ch, fil, fils, N, nf, S, T } from "./devutil-lib";

type Src = { path: string; data: Uint8Array };
const norm = (p: string) => p.replace(/\\/g, "/").replace(/^\.?\//, "").replace(/\/{2,}/g, "/");
/** Picked files, with any .zip expanded; the common top folder of a zip is kept as part of each path. */
const tree = (i: Inputs, key = "files"): Src[] => {
  const v = i[key], list = (Array.isArray(v) ? v : v ? [v] : []) as Bytes[];
  if (!list.length) throw new UserError("Pick files, or a .zip of the folder");
  const out: Src[] = [];
  for (const f of list) {
    if (/\.zip$/i.test(f.name)) for (const [p, d] of Object.entries(unzipSync(f.data))) { if (!p.endsWith("/") && !/(^|\/)__MACOSX\//.test(p)) out.push({ path: norm(p), data: d }); }
    else out.push({ path: norm(f.name), data: f.data });
  }
  return out.sort((a, b) => (a.path < b.path ? -1 : 1));
};
const isBinary = (d: Uint8Array) => d.subarray(0, 8000).includes(0);
const text = (d: Uint8Array) => str(d).replace(/^\uFEFF/, "");

// ---- .gitignore
const globRe = (g: string) => {
  let r = "";
  for (let k = 0; k < g.length; k++) {
    const c = g[k];
    if (c === "*" && g[k + 1] === "*") { if (g[k + 2] === "/") { r += "(?:.*/)?"; k += 2; } else { r += ".*"; k++; } }
    else if (c === "*") r += "[^/]*";
    else if (c === "?") r += "[^/]";
    else if (c === "[") { const e = g.indexOf("]", k); if (e > k) { r += "[" + g.slice(k + 1, e).replace(/^!/, "^").replace(/\\/g, "\\\\") + "]"; k = e; } else r += "\\["; }
    else if (c === "\\" && k + 1 < g.length) r += "\\" + g[++k];
    else r += /[.+^${}()|\\]/.test(c) ? "\\" + c : c;
  }
  return r;
};
type Rule = { re: RegExp; neg: boolean; dir: boolean };
const DEFAULT_IGNORE = [".git/", "node_modules/", ".DS_Store", "__pycache__/", ".venv/", "venv/", "dist/", "build/", ".next/", "target/", "*.min.js", "*.map", "*.lock", "package-lock.json", "pnpm-lock.yaml", "yarn.lock"];
const rulesFrom = (base: string, lines: string[]): Rule[] => lines.map((l) => l.replace(/(?<!\\)\s+$/, "")).filter((l) => l && !l.startsWith("#")).map((l) => {
  const neg = l.startsWith("!"), body = (neg ? l.slice(1) : l).replace(/^\\/, ""), dir = body.endsWith("/"), p = dir ? body.slice(0, -1) : body, anchored = p.includes("/");
  const pre = base ? globRe(base) + "/" : "";
  return { re: new RegExp(`^${pre}${anchored ? "" : "(?:.*/)?"}${globRe(p.replace(/^\//, ""))}$`), neg, dir };
});
/** Drop paths a .gitignore (any level) or the default list excludes. */
const ignoreFilter = (files: Src[], defaults: boolean) => {
  const rules = [...(defaults ? rulesFrom("", DEFAULT_IGNORE) : []), ...files.filter((f) => /(^|\/)\.gitignore$/.test(f.path)).flatMap((f) => rulesFrom(f.path.replace(/\/?\.gitignore$/, ""), text(f.data).split(/\r?\n/)))];
  const ignored = (path: string) => {
    const parts = path.split("/");
    for (let k = 1; k <= parts.length; k++) {
      const p = parts.slice(0, k).join("/"), isDir = k < parts.length;
      let hit = false;
      for (const r of rules) if ((!r.dir || isDir) && r.re.test(p)) hit = !r.neg;
      if (hit) return true;
    }
    return false;
  };
  return files.filter((f) => !ignored(f.path));
};

// ---- languages: [name, extensions/filenames, line comments, block comments]
const LANGS: [string, string, string[], [string, string][]][] = [
  ["TypeScript", ".ts .tsx .mts .cts", ["//"], [["/*", "*/"]]], ["JavaScript", ".js .jsx .mjs .cjs", ["//"], [["/*", "*/"]]], ["Python", ".py .pyw .pyi", ["#"], [['"""', '"""'], ["'''", "'''"]]],
  ["Go", ".go", ["//"], [["/*", "*/"]]], ["Rust", ".rs", ["//"], [["/*", "*/"]]], ["C", ".c .h", ["//"], [["/*", "*/"]]], ["C++", ".cpp .cc .cxx .hpp .hh .hxx", ["//"], [["/*", "*/"]]],
  ["C#", ".cs", ["//"], [["/*", "*/"]]], ["Java", ".java", ["//"], [["/*", "*/"]]], ["Kotlin", ".kt .kts", ["//"], [["/*", "*/"]]], ["Swift", ".swift", ["//"], [["/*", "*/"]]],
  ["Objective-C", ".m .mm", ["//"], [["/*", "*/"]]], ["Dart", ".dart", ["//"], [["/*", "*/"]]], ["Scala", ".scala .sc", ["//"], [["/*", "*/"]]], ["Groovy", ".groovy .gradle", ["//"], [["/*", "*/"]]],
  ["PHP", ".php", ["//", "#"], [["/*", "*/"]]], ["Ruby", ".rb .rake .gemspec Gemfile Rakefile Podfile", ["#"], [["=begin", "=end"]]], ["Shell", ".sh .bash .zsh .ksh .fish", ["#"], []],
  ["PowerShell", ".ps1 .psm1", ["#"], [["<#", "#>"]]], ["Lua", ".lua", ["--"], [["--[[", "]]"]]], ["SQL", ".sql", ["--"], [["/*", "*/"]]], ["HTML", ".html .htm", [], [["<!--", "-->"]]],
  ["CSS", ".css", [], [["/*", "*/"]]], ["SCSS", ".scss .sass", ["//"], [["/*", "*/"]]], ["Less", ".less", ["//"], [["/*", "*/"]]], ["Vue", ".vue", ["//"], [["<!--", "-->"], ["/*", "*/"]]],
  ["Svelte", ".svelte", ["//"], [["<!--", "-->"], ["/*", "*/"]]], ["Markdown", ".md .markdown .mdx", [], []], ["JSON", ".json .jsonc", [], []], ["YAML", ".yml .yaml", ["#"], []], ["TOML", ".toml", ["#"], []],
  ["XML", ".xml .xsd .xsl .plist .svg", [], [["<!--", "-->"]]], ["Dockerfile", "Dockerfile .dockerfile", ["#"], []], ["Makefile", "Makefile .mk GNUmakefile", ["#"], []], ["CMake", "CMakeLists.txt .cmake", ["#"], []],
  ["R", ".r .R", ["#"], []], ["Haskell", ".hs", ["--"], [["{-", "-}"]]], ["Elixir", ".ex .exs", ["#"], []], ["Erlang", ".erl .hrl", ["%"], []], ["Clojure", ".clj .cljs .edn", [";"], []],
  ["Perl", ".pl .pm", ["#"], []], ["Zig", ".zig", ["//"], []], ["Nim", ".nim", ["#"], [["#[", "]#"]]], ["Julia", ".jl", ["#"], [["#=", "=#"]]], ["Terraform", ".tf .tfvars .hcl", ["#", "//"], [["/*", "*/"]]],
  ["Protobuf", ".proto", ["//"], [["/*", "*/"]]], ["GraphQL", ".graphql .gql", ["#"], []], ["INI", ".ini .cfg .conf", [";", "#"], []], ["Batch", ".bat .cmd", ["::", "REM "], []], ["Plain Text", ".txt .text", [], []],
];
const LANG_BY = new Map<string, (typeof LANGS)[number]>();
for (const l of LANGS) for (const k of l[1].split(" ")) LANG_BY.set(k, l);
const langOf = (path: string) => { const b = path.split("/").pop()!, e = b.includes(".") ? b.slice(b.lastIndexOf(".")) : ""; return LANG_BY.get(b) ?? LANG_BY.get(e) ?? LANG_BY.get(e.toLowerCase()); };
const BRANCH = /\b(if|for|foreach|while|case|catch|except|elif|elsif|unless|until|switch|match|guard|when)\b|&&|\|\||\?\?/g;

type Count = { lines: number; code: number; comments: number; blanks: number; complexity: number };
/** cloc-style classification: blank, comment-only, or code (strings are respected so "//" inside quotes stays code). */
function countLines(src: string, lang: (typeof LANGS)[number]): Count {
  const [, , lc, bc] = lang, c: Count = { lines: 0, code: 0, comments: 0, blanks: 0, complexity: 0 }, py = lang[0] === "Python";
  let close: string | null = null;
  const ls = src.split(/\r\n|\r|\n/);
  if (ls[ls.length - 1] === "") ls.pop();
  for (const line of ls) {
    c.lines++;
    const t = line.trim();
    if (!t) { c.blanks++; continue; }
    let code = "", comment = false, q: string | null = null;
    for (let k = 0; k < t.length;) {
      if (close) { const e = t.indexOf(close, k); comment = true; if (e < 0) { k = t.length; break; } k = e + close.length; close = null; continue; }
      const ch_ = t[k];
      if (q) { code += ch_; if (ch_ === "\\") { code += t[k + 1] ?? ""; k += 2; continue; } if (ch_ === q) q = null; k++; continue; }
      const blk = bc.find(([o]) => t.startsWith(o, k) && (!py || (k === 0 && !code)));
      if (blk) { close = blk[1]; k += blk[0].length; comment = true; continue; }
      if (lc.some((m) => t.startsWith(m, k))) { comment = true; break; }
      if ((ch_ === '"' || ch_ === "'" || ch_ === "`") && lang[0] !== "Markdown" && lang[0] !== "Plain Text") q = ch_;
      code += ch_; k++;
    }
    if (code.trim()) { c.code++; c.complexity += (code.match(BRANCH) ?? []).length; } else if (comment) c.comments++; else c.code++;
  }
  return c;
}
type Row = { language: string; files: number } & Count;
function stats(files: Src[]): Row[] {
  const by = new Map<string, Row>();
  for (const f of ignoreFilter(files, true)) {
    const l = langOf(f.path);
    if (!l || isBinary(f.data)) continue;
    const c = countLines(text(f.data), l), r = by.get(l[0]) ?? { language: l[0], files: 0, lines: 0, code: 0, comments: 0, blanks: 0, complexity: 0 };
    r.files++; r.lines += c.lines; r.code += c.code; r.comments += c.comments; r.blanks += c.blanks; r.complexity += c.complexity;
    by.set(l[0], r);
  }
  return [...by.values()].sort((a, b) => b.code - a.code || a.language.localeCompare(b.language));
}
const table = (rows: Row[], cols: (keyof Row)[]) => {
  const total = cols.reduce((o, k) => ({ ...o, [k]: k === "language" ? "Total" : rows.reduce((a, r) => a + (r[k] as number), 0) }), {} as Record<string, string | number>);
  const all = [Object.fromEntries(cols.map((k) => [k, k[0].toUpperCase() + k.slice(1)])), ...rows, total] as Record<string, string | number>[];
  const w = cols.map((k) => Math.max(...all.map((r) => String(r[k]).length)));
  const fmt = (r: Record<string, string | number>) => cols.map((k, j) => (j ? String(r[k]).padStart(w[j]) : String(r[k]).padEnd(w[j]))).join("  ").trimEnd();
  const rule = "─".repeat(w.reduce((a, b) => a + b + 2, -2));
  return [fmt(all[0]), rule, ...all.slice(1, -1).map(fmt), rule, fmt(total)].join("\n");
};
const COCOMO: Record<string, [number, number, number, number]> = { organic: [2.4, 1.05, 2.5, 0.38], "semi-detached": [3.0, 1.12, 2.5, 0.35], embedded: [3.6, 1.2, 2.5, 0.32] };

// ---- secrets (rule ids follow gitleaks naming where one exists)
const SECRETS: [string, RegExp][] = [
  ["private-key", /-----BEGIN[ A-Z0-9_-]{0,100}PRIVATE KEY( BLOCK)?-----/],
  ["aws-access-token", /\b((?:A3T[A-Z0-9]|AKIA|ASIA|ABIA|ACCA)[A-Z2-7]{16})\b/],
  ["github-pat", /\bghp_[0-9a-zA-Z]{36}\b/], ["github-fine-grained-pat", /\bgithub_pat_\w{82}\b/], ["github-oauth", /\bgho_[0-9a-zA-Z]{36}\b/], ["github-app-token", /\b(?:ghu|ghs)_[0-9a-zA-Z]{36}\b/],
  ["gitlab-pat", /\bglpat-[\w-]{20}\b/], ["slack-token", /\bxox[baprs]-[0-9a-zA-Z-]{10,}/], ["slack-webhook", /https:\/\/hooks\.slack\.com\/(?:services|workflows)\/[A-Za-z0-9+/]{43,56}/],
  ["stripe-access-token", /\b(?:sk|rk)_(?:test|live|prod)_[a-zA-Z0-9]{10,99}\b/], ["gcp-api-key", /\bAIza[\w-]{35}\b/], ["openai-api-key", /\bsk-(?:proj|svcacct|admin)-[A-Za-z0-9_-]{20,}|\bsk-[a-zA-Z0-9]{20}T3BlbkFJ[a-zA-Z0-9]{20}\b/],
  ["anthropic-api-key", /\bsk-ant-(?:api|admin)\d{2}-[\w-]{80,}/], ["sendgrid-api-token", /\bSG\.[\w-]{22}\.[\w-]{43}\b/], ["twilio-api-key", /\bSK[0-9a-fA-F]{32}\b/], ["npm-access-token", /\bnpm_[a-zA-Z0-9]{36}\b/],
  ["jwt", /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/], ["database-url-password", /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqp):\/\/[^\s:/@]+:[^\s@/]{3,}@[^\s/]+/],
  ["generic-api-key", /(?:api[_-]?key|apikey|secret|token|passw(?:or)?d|auth)[\w-]{0,20}\s*[:=]\s*["']([A-Za-z0-9_\-+/=.]{16,})["']/i],
];
const entropy = (s: string) => { const f = new Map<string, number>(); for (const c of s) f.set(c, (f.get(c) ?? 0) + 1); return [...f.values()].reduce((a, n) => a - (n / s.length) * Math.log2(n / s.length), 0); };
const redact = (s: string) => (s.length <= 8 ? "*".repeat(s.length) : `${s.slice(0, 4)}…${"*".repeat(4)} (${s.length} chars)`);
type Finding = { file: string; line: number; rule: string; secret: string; entropy: number };
function scan(files: Src[]): Finding[] {
  const out: Finding[] = [];
  for (const f of files) {
    if (isBinary(f.data)) continue;
    text(f.data).split(/\r?\n/).forEach((line, k) => {
      if (/gitleaks:allow/.test(line)) return;
      for (const [rule, re] of SECRETS) {
        const m = re.exec(line);
        if (!m) continue;
        const s = m[1] ?? m[0], e = Math.round(entropy(s) * 100) / 100;
        if (rule === "generic-api-key" && (e < 3.5 || /^[a-z]+$|example|placeholder|xxxx|changeme|your[_-]/i.test(s))) continue;
        out.push({ file: f.path, line: k + 1, rule, secret: redact(s), entropy: e });
        break;
      }
    });
  }
  return out;
}

// ---- links
const slug = (h: string) => h.trim().toLowerCase().replace(/<[^>]+>|[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");
const anchorsOf = (path: string, src: string) => {
  const a = new Set<string>(), seen = new Map<string, number>();
  if (/\.(md|markdown|mdx)$/i.test(path)) for (const m of src.matchAll(/^#{1,6}\s+(.+?)\s*#*\s*$/gm)) { const s = slug(m[1]), n = seen.get(s) ?? 0; a.add(n ? `${s}-${n}` : s); seen.set(s, n + 1); }
  for (const m of src.matchAll(/\b(?:id|name)\s*=\s*["']([^"']+)["']/g)) a.add(m[1]);
  return a;
};
const linksOf = (path: string, src: string) => {
  const out: { line: number; url: string }[] = [], lineAt = (i: number) => src.slice(0, i).split("\n").length;
  const body = /\.(md|markdown|mdx)$/i.test(path) ? src.replace(/^(```|~~~)[\s\S]*?^\1/gm, (m) => m.replace(/[^\n]/g, " ")) : src;
  for (const m of body.matchAll(/!?\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+["'][^)]*["'])?\s*\)/g)) out.push({ line: lineAt(m.index!), url: m[1] });
  for (const m of body.matchAll(/^\s*\[[^\]]+\]:\s*<?(\S+?)>?(?:\s|$)/gm)) out.push({ line: lineAt(m.index!), url: m[1] });
  for (const m of body.matchAll(/<(?:a|img|link|script|source|iframe)\b[^>]*?\s(?:href|src)\s*=\s*["']([^"']+)["']/gi)) out.push({ line: lineAt(m.index!), url: m[1] });
  return out;
};
const resolve = (from: string, rel: string) => {
  const parts = (rel.startsWith("/") ? [] : from.split("/").slice(0, -1));
  for (const p of rel.replace(/^\//, "").split("/")) { if (p === "..") parts.pop(); else if (p && p !== ".") parts.push(p); }
  return parts.join("/");
};

// ---- lockfiles → packages
type Pkg = { name: string; version: string; type: string; purl: string; path: string };
const purl = (t: string, name: string, v: string) => `pkg:${t}/${name.startsWith("@") ? "%40" + name.slice(1) : name}@${v}`;
function lockPackages(f: Src): Pkg[] {
  const b = f.path.split("/").pop()!, s = text(f.data), out: Pkg[] = [], add = (type: string, pt: string, name: string, version: string) => name && version && out.push({ name, version, type, purl: purl(pt, name, version), path: f.path });
  if (b === "package-lock.json" || b === "npm-shrinkwrap.json") {
    const j = JSON.parse(s);
    if (j.packages) { for (const [k, v] of Object.entries(j.packages as Record<string, { version?: string; name?: string; link?: boolean }>)) if (k && !v.link) add("npm", "npm", v.name ?? k.replace(/^.*node_modules\//, ""), v.version ?? ""); }
    else { const walk = (deps: Record<string, { version: string; dependencies?: object }>) => { for (const [n, v] of Object.entries(deps ?? {})) { add("npm", "npm", n, v.version); walk(v.dependencies as never); } }; walk(j.dependencies); }
  } else if (b === "yarn.lock") {
    for (const m of s.matchAll(/^"?((?:@[^@\s"]+\/)?[^@\s"]+)@[^\n]*:\n(?:\s+[^\n]*\n)*?\s+version:?\s+"?([^"\s]+)"?/gm)) add("npm", "npm", m[1], m[2]);
  } else if (b === "pnpm-lock.yaml") {
    for (const m of s.matchAll(/^ {2}'?\/?((?:@[^@/\s]+\/)?[^@\s/']+)[@/](\d[^:('\s]*)/gm)) add("npm", "npm", m[1], m[2]);
  } else if (/^requirements.*\.txt$/.test(b)) {
    for (const m of s.matchAll(/^\s*([A-Za-z0-9][\w.-]*)(?:\[[^\]]*\])?\s*===?\s*([\w.!+-]+)/gm)) add("python", "pypi", m[1].toLowerCase(), m[2]);
  } else if (b === "Pipfile.lock") {
    const j = JSON.parse(s);
    for (const sec of ["default", "develop"]) for (const [n, v] of Object.entries((j[sec] ?? {}) as Record<string, { version?: string }>)) add("python", "pypi", n.toLowerCase(), (v.version ?? "").replace(/^==/, ""));
  } else if (b === "poetry.lock" || b === "Cargo.lock" || b === "uv.lock") {
    const [type, pt] = b === "Cargo.lock" ? ["rust-crate", "cargo"] : ["python", "pypi"];
    for (const m of s.matchAll(/\[\[package\]\]\s*\nname\s*=\s*"([^"]+)"\s*\nversion\s*=\s*"([^"]+)"/g)) add(type, pt, m[1], m[2]);
  } else if (b === "go.sum") {
    const seen = new Set<string>();
    for (const m of s.matchAll(/^(\S+)\s+(v[^\s/]+?)(?:\/go\.mod)?\s+h1:/gm)) if (!seen.has(m[1] + m[2])) { seen.add(m[1] + m[2]); add("go-module", "golang", m[1], m[2]); }
  } else if (b === "go.mod") {
    for (const m of s.matchAll(/^\s*(?:require\s+)?([\w.-]+\.[\w.-]+\/\S+)\s+(v\S+)/gm)) add("go-module", "golang", m[1], m[2]);
  } else if (b === "Gemfile.lock") {
    for (const m of s.matchAll(/^ {4}([\w.-]+) \(([^)]+)\)$/gm)) add("gem", "gem", m[1], m[2]);
  } else if (b === "composer.lock") {
    const j = JSON.parse(s);
    for (const p of [...(j.packages ?? []), ...(j["packages-dev"] ?? [])]) add("php-composer", "composer", p.name, String(p.version).replace(/^v/, ""));
  }
  return out;
}
const LOCKS = /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|requirements[^/]*\.txt|Pipfile\.lock|poetry\.lock|uv\.lock|Cargo\.lock|go\.sum|go\.mod|Gemfile\.lock|composer\.lock)$/;

// ---- shell re-indent: a stack of open blocks (then/do/{/( = "blk", case…in = "case", a case branch = "pat").
function shfmt(src: string, unit: string): string {
  const out: string[] = [], stack: string[] = [], here: { end: string; strip: boolean }[] = [];
  let cont = false;
  for (const raw of src.replace(/\r\n/g, "\n").split("\n")) {
    if (here.length) { out.push(raw); if ((here[0].strip ? raw.replace(/^\t+/, "") : raw) === here[0].end) here.shift(); continue; }
    const t = raw.trim();
    if (!t) { out.push(""); cont = false; continue; }
    const code = t.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, "''").replace(/(^|\s)#.*$/, "").replace(/\$\{[^}]*\}|\$\([^)]*\)|\(\)/g, " ").trim();
    const top = stack[stack.length - 1], pattern = top === "case" && /^[^()]*\)/.test(code) && !/^esac\b/.test(code);
    let d = stack.length, skip = 0;
    if (/^(fi|done|\}|\))(\W|$)/.test(code)) { stack.pop(); d--; skip = 1; }
    else if (/^esac\b/.test(code)) { if (top === "pat") stack.pop(); stack.pop(); d = stack.length; skip = 1; }
    else if (/^(else|elif)\b/.test(code)) { d--; skip = /^elif\b/.test(code) ? 1 : 0; }
    out.push(unit.repeat(Math.max(0, d) + (cont ? 1 : 0)) + t);
    cont = t.endsWith("\\");
    if (pattern && !/;;\s*$/.test(code)) stack.push("pat");
    const toks = [...(pattern ? code.replace(/^[^()]*\)/, "") : code).matchAll(/\b(then|do|fi|done|esac|case)\b|[{}]|;;|\($/g)].map((m) => m[0]);
    if (/^elif\b/.test(code)) toks.splice(toks.indexOf("then"), 1);
    for (const k of toks.slice(skip && /^(fi|done|esac|\})/.test(code) ? 1 : 0)) {
      if (k === "then" || k === "do" || k === "{" || k === "(") stack.push("blk");
      else if (k === "fi" || k === "done" || k === "}") stack.pop();
      else if (k === "case") stack.push("case");
      else if (k === "esac") { if (stack[stack.length - 1] === "pat") stack.pop(); stack.pop(); }
      else if (k === ";;" && stack[stack.length - 1] === "pat") stack.pop();
    }
    for (const m of code.matchAll(/<<(-?)\s*(['"]?)([\w.-]+)\2/g)) here.push({ end: m[3], strip: m[1] === "-" });
  }
  return out.join("\n");
}

const zipOf = (files: Record<string, string>) => { const enc = new TextEncoder(), o: Record<string, Uint8Array> = {}; for (const [k, v] of Object.entries(files)) o[k] = enc.encode(v); return o; };
const proj = (files: Record<string, string>) => [file("proj.zip", zipSync(zipOf(files)), "application/zip")];
const PROJ: Record<string, string> = {
  "app/src/main.ts": "// entry\nimport { x } from \"./x\";\n\n/* block\n   comment */\nconst url = \"http://a\"; // trailing\nif (x && url) {\n  console.log(x);\n}\n",
  "app/src/util.py": "#!/usr/bin/env python3\n\"\"\"Module doc.\"\"\"\n\ndef f(a):\n    # note\n    if a or not a:\n        return 1\n",
  "app/README.md": "# Title\n\nSee [util](src/util.py) and [missing](docs/nope.md) and [Intro](#title).\n",
  "app/node_modules/dep/index.js": "module.exports = 1;\n", "app/.gitignore": "*.log\nbuild/\n", "app/debug.log": "noise\n", "app/build/out.js": "x\n",
};
const FAKE_GH = "gh" + "p_" + "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8";

export const tools: Tool[] = [
  T("dev.code-stats", "Code Line Counter", "dev", "Files, code, comment and blank lines per language (pick files or a .zip of the folder; .gitignore respected).",
    [fils("files", "*/*", { hint: "source files or a .zip" })],
    (i) => { const r = stats(tree(i)); if (!r.length) throw new UserError("No source files recognised"); return table(r, ["language", "files", "lines", "blanks", "comments", "code"]); },
    [[{ files: proj(PROJ) }, "Language    Files  Lines  Blanks  Comments  Code\n────────────────────────────────────────────────\nTypeScript      1      9       1         3     5\nPython          1      7       1         3     3\nMarkdown        1      3       1         0     2\n────────────────────────────────────────────────\nTotal           3     19       3         6    10"],
      [{ files: [file("a.go", "package main\n\n// c\nfunc main() { s := \"// not a comment\"; _ = s }\n"), file("b.txt", "\u0000\u0001")] }, "Language  Files  Lines  Blanks  Comments  Code\n──────────────────────────────────────────────\nGo            1      4       1         1     2\n──────────────────────────────────────────────\nTotal         1      4       1         1     2"]]),

  T("dev.code-stats-json", "Code Line Counts (JSON)", "dev", "Per-language line counts and branch complexity as JSON.",
    [fils("files", "*/*", { hint: "source files or a .zip" })],
    (i) => stats(tree(i)),
    [[{ files: proj(PROJ) }, [{ language: "TypeScript", files: 1, lines: 9, code: 5, comments: 3, blanks: 1, complexity: 2 }, { language: "Python", files: 1, lines: 7, code: 3, comments: 3, blanks: 1, complexity: 1 }, { language: "Markdown", files: 1, lines: 3, code: 2, comments: 0, blanks: 1, complexity: 0 }]]]),

  T("dev.code-cost", "Code Cost (COCOMO)", "dev", "Per-language complexity plus a basic COCOMO estimate of effort, schedule, team size and cost to build.",
    [fils("files", "*/*", { hint: "source files or a .zip" }), ch("project", Object.keys(COCOMO)), nf("salary", 56286, { hint: "average yearly wage" }), nf("overhead", 2.4)],
    (i) => {
      const rows = stats(tree(i)), code = rows.reduce((a, r) => a + r.code, 0), [a, b, c, d] = COCOMO[S(i.project, "organic")] ?? COCOMO.organic;
      const effort = a * (code / 1000) ** b, months = code ? c * effort ** d : 0, cost = effort * (N(i.salary, 56286) / 12) * N(i.overhead, 2.4);
      const f = (x: number, p = 2) => x.toLocaleString("en-US", { maximumFractionDigits: p, minimumFractionDigits: p });
      return `${table(rows, ["language", "files", "code", "complexity"])}\n\nEstimated cost to develop (${S(i.project, "organic")}): $${Math.round(cost).toLocaleString("en-US")}\nEstimated schedule effort: ${f(months)} months\nEstimated people required: ${f(months ? effort / months : 0)}`;
    },
    [[{ files: [file("a.py", "x = 1\n".repeat(1000))] }, "Language  Files  Code  Complexity\n─────────────────────────────────\nPython        1  1000           0\n─────────────────────────────────\nTotal         1  1000           0\n\nEstimated cost to develop (organic): $27,017\nEstimated schedule effort: 3.49 months\nEstimated people required: 0.69"],
      [{ files: [file("a.c", "int x;\n".repeat(10000))], project: ["embedded"], salary: 120000, overhead: 1 }, (o) => /\$\d{3},\d{3}\n/.test(String(o)) && String(o).includes("$570,562")]]),

  T("dev.repo-pack", "Pack Code for an LLM", "dev", "One file with a folder's tree and source (Markdown, XML, plain or JSON), skipping ignored, binary and secret-bearing files.",
    [fils("files", "*/*", { hint: "source files or a .zip" }), ch("style", ["markdown", "xml", "plain", "json"]), nf("maxFileKb", 512)],
    (i) => {
      const all = ignoreFilter(tree(i), true), max = N(i.maxFileKb, 512) * 1024, style = S(i.style, "markdown"), skipped: string[] = [];
      const keep = all.filter((f) => { if (isBinary(f.data)) return skipped.push(`${f.path} (binary)`), false; if (f.data.length > max) return skipped.push(`${f.path} (too large)`), false; if (scan([f]).length) return skipped.push(`${f.path} (possible secret)`), false; return true; });
      const files = keep.map((f) => ({ path: f.path, content: text(f.data) })), chars = files.reduce((a, f) => a + f.content.length, 0);
      const summary = `${files.length} files, ${chars} characters (~${Math.ceil(chars / 4)} tokens)${skipped.length ? `; skipped: ${skipped.join(", ")}` : ""}`;
      const treeText = files.map((f) => f.path).join("\n"), fence = (s: string) => "`".repeat(Math.max(3, ...[...s.matchAll(/`{3,}/g)].map((m) => m[0].length + 1)));
      const ext = (p: string) => (p.split(".").pop() ?? "").toLowerCase();
      const body = style === "json" ? JSON.stringify({ summary, tree: files.map((f) => f.path), files: Object.fromEntries(files.map((f) => [f.path, f.content])) }, null, 2)
        : style === "xml" ? `<summary>${summary}</summary>\n<directory_structure>\n${treeText}\n</directory_structure>\n<files>\n${files.map((f) => `<file path="${f.path.replace(/"/g, "&quot;")}">\n${f.content.replace(/]]>/g, "]]]]><![CDATA[>")}\n</file>`).join("\n")}\n</files>\n`
          : style === "plain" ? `${summary}\n\n${"=".repeat(16)}\nDirectory structure\n${"=".repeat(16)}\n${treeText}\n\n${files.map((f) => `${"=".repeat(16)}\nFile: ${f.path}\n${"=".repeat(16)}\n${f.content}`).join("\n\n")}\n`
            : `# Packed code\n\n${summary}\n\n## Directory structure\n\n\`\`\`\n${treeText}\n\`\`\`\n\n## Files\n\n${files.map((f) => { const fe = fence(f.content); return `### ${f.path}\n\n${fe}${ext(f.path)}\n${f.content.replace(/\n$/, "")}\n${fe}`; }).join("\n\n")}\n`;
      return file(`packed.${style === "markdown" ? "md" : style === "plain" ? "txt" : style}`, body, style === "json" ? "application/json" : style === "xml" ? "application/xml" : "text/plain");
    },
    [[{ files: proj({ "r/a.ts": "const a = 1;\n", "r/.env": `TOKEN=${FAKE_GH}\n`, "r/n.md": "```js\nx\n```\n", "r/img.png": "\u0089PNG\u0000" }) }, (o) => {
      const s = str((o as Bytes).data);
      return (o as Bytes).name === "packed.md" && s.includes("2 files") && s.includes("skipped: r/.env (possible secret), r/img.png (binary)") && s.includes("### r/a.ts\n\n```ts\nconst a = 1;\n```") && s.includes("### r/n.md\n\n````md\n```js\nx\n```\n````") && !s.includes(FAKE_GH);
    }],
      [{ files: proj(PROJ), style: ["json"] }, (o) => { const j = JSON.parse(str((o as Bytes).data)); return JSON.stringify(j.tree) === '["app/.gitignore","app/README.md","app/src/main.ts","app/src/util.py"]'; }]]),

  T("dev.secret-scan", "Secret Scanner", "crypto", "Find leaked keys and tokens (AWS, GitHub, Slack, Stripe, Google, OpenAI, private keys, DB URLs, high-entropy secrets); matches are redacted.",
    [fils("files", "*/*", { hint: "files or a .zip of a folder" })],
    (i) => scan(ignoreFilter(tree(i), false).filter((f) => !/(^|\/)\.git\//.test(f.path))),
    [[{ files: proj({ "x/config.js": `const k = "AKIAIOSFODNN7EXAMPLE";\nconst t = '${FAKE_GH}';\n`, "x/db.env": "DATABASE_URL=postgres://app:s3cretPw@db.internal:5432/app\napi_key = \"aB3dE5gH7jK9mN1pQ3sT5vX7z\"\npassword = \"changeme-changeme\"\n", "x/ok.txt": "nothing here; # gitleaks:allow AKIAIOSFODNN7EXAMPLE\n" }) },
      [{ file: "x/config.js", line: 1, rule: "aws-access-token", secret: "AKIA…**** (20 chars)", entropy: 3.68 }, { file: "x/config.js", line: 2, rule: "github-pat", secret: "ghp_…**** (40 chars)", entropy: 4.82 },
        { file: "x/db.env", line: 1, rule: "database-url-password", secret: "post…**** (40 chars)", entropy: 4.41 }, { file: "x/db.env", line: 2, rule: "generic-api-key", secret: "aB3d…**** (25 chars)", entropy: 4.4 }]],
      [{ files: [file("clean.ts", "export const x = process.env.API_KEY;\n")] }, []]]),

  T("dev.check-links-offline", "Check Links (offline)", "dev", "Find broken relative links and #anchors in Markdown/HTML among the picked files (web links are listed, not fetched).",
    [fils("files", ".md,.markdown,.html,.htm,*/*", { hint: "the docs plus the files they link to, or a .zip" })],
    (i) => {
      const all = tree(i), byPath = new Map(all.map((f) => [f.path, f])), broken: { file: string; line: number; link: string; reason: string }[] = [], anchors = new Map<string, Set<string>>();
      const anc = (p: string) => { let a = anchors.get(p); if (!a) anchors.set(p, (a = anchorsOf(p, text(byPath.get(p)!.data)))); return a; };
      let checked = 0, external = 0;
      for (const f of all.filter((f) => /\.(md|markdown|mdx|html?)$/i.test(f.path))) {
        for (const { line, url } of linksOf(f.path, text(f.data))) {
          if (/^[a-z][\w+.-]*:/i.test(url) || url.startsWith("//")) { external++; continue; }
          checked++;
          const [p, h] = url.split("#"), target = p ? resolve(f.path, decodeURIComponent(p)) : f.path;
          const hit = byPath.has(target) ? target : byPath.has(target + "/index.html") ? target + "/index.html" : byPath.has(target + "/README.md") ? target + "/README.md" : all.some((x) => x.path.startsWith(target + "/")) ? "" : null;
          if (hit === null) broken.push({ file: f.path, line, link: url, reason: "file not found" });
          else if (h && hit && !anc(hit).has(decodeURIComponent(h))) broken.push({ file: f.path, line, link: url, reason: "anchor not found" });
        }
      }
      return { checked, external, broken };
    },
    [[{ files: proj(PROJ) }, { checked: 3, external: 0, broken: [{ file: "app/README.md", line: 3, link: "docs/nope.md", reason: "file not found" }] }],
      [{ files: [file("d/a.md", "## Getting Started\n## Getting Started\n[x](b.html#top) [y](#getting-started-1) [z](#nope) [w](https://e.com) ![i](../img/p.png)\n```\n[skip](ghost.md)\n```\n"), file("d/b.html", '<a id="top" href="mailto:a@b.c">m</a>'), file("img/p.png", "x")] },
        { checked: 4, external: 2, broken: [{ file: "d/a.md", line: 3, link: "#nope", reason: "anchor not found" }] }]]),

  T("dev.sbom", "SBOM from Lockfiles", "dev", "Software bill of materials (packages and versions) from lockfiles: npm, yarn, pnpm, pip, Pipfile, poetry, uv, Cargo, Go, Bundler, Composer.",
    [fils("files", "*/*", { hint: "lockfiles, or a .zip of the project" }), ch("format", ["syft-json", "cyclonedx-json", "table"])],
    (i) => {
      const locks = tree(i).filter((f) => LOCKS.test(f.path) && !/(^|\/)node_modules\//.test(f.path)), fmt = S(i.format, "syft-json");
      if (!locks.length) throw new UserError("No lockfiles found (package-lock.json, yarn.lock, Cargo.lock, go.sum, requirements.txt…)");
      const seen = new Set<string>(), pkgs = locks.flatMap(lockPackages).filter((p) => !seen.has(p.purl) && seen.add(p.purl)).sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name) || a.version.localeCompare(b.version, undefined, { numeric: true }));
      if (fmt === "table") return pkgs.map((p) => `${p.name}  ${p.version}  ${p.type}`).join("\n");
      const doc = fmt === "cyclonedx-json"
        ? { bomFormat: "CycloneDX", specVersion: "1.5", version: 1, metadata: { tools: [{ name: "utopia-sbom" }] }, components: pkgs.map((p) => ({ type: "library", name: p.name, version: p.version, purl: p.purl, "bom-ref": p.purl })) }
        : { artifacts: pkgs.map((p) => ({ id: p.purl, name: p.name, version: p.version, type: p.type, foundBy: "utopia-lockfile-cataloger", locations: [{ path: "/" + p.path }], purl: p.purl })), source: { type: "directory" }, descriptor: { name: "utopia-sbom" }, schema: { version: "16.0.0" } };
      return file("sbom.json", JSON.stringify(doc, null, 2), "application/json");
    },
    [[{ files: [file("package-lock.json", JSON.stringify({ lockfileVersion: 3, packages: { "": { name: "me" }, "node_modules/@scope/a": { version: "1.2.3" }, "node_modules/b": { version: "2.0.0" }, "node_modules/@scope/a/node_modules/b": { version: "1.0.0" } } })),
      file("Cargo.lock", "version = 3\n\n[[package]]\nname = \"serde\"\nversion = \"1.0.200\"\nsource = \"registry\"\n"), file("go.sum", "golang.org/x/text v0.14.0 h1:abc=\ngolang.org/x/text v0.14.0/go.mod h1:def=\n"),
      file("requirements.txt", "requests==2.31.0\n# comment\nFlask[async]>=3\nnumpy == 1.26.4\n"), file("Gemfile.lock", "GEM\n  specs:\n    rack (3.0.8)\n      x (>= 1)\n")], format: ["table"] },
      "rack  3.0.8  gem\ngolang.org/x/text  v0.14.0  go-module\n@scope/a  1.2.3  npm\nb  1.0.0  npm\nb  2.0.0  npm\nnumpy  1.26.4  python\nrequests  2.31.0  python\nserde  1.0.200  rust-crate"],
      [{ files: [file("yarn.lock", '# yarn lockfile v1\n\n"@babel/core@^7.0.0", "@babel/core@^7.1.0":\n  version "7.24.0"\n  resolved "x"\n\nlodash@^4.17.21:\n  version "4.17.21"\n')] }, (o) => {
        const j = JSON.parse(str((o as Bytes).data)); return j.artifacts.length === 2 && j.artifacts[0].purl === "pkg:npm/%40babel/core@7.24.0" && j.artifacts[1].name === "lodash" && j.artifacts[1].locations[0].path === "/yarn.lock";
      }],
      [{ files: [file("pnpm-lock.yaml", "lockfileVersion: '9.0'\n\npackages:\n\n  '@types/node@20.11.5':\n    resolution: {}\n\n  react@18.2.0:\n    resolution: {}\n")], format: ["cyclonedx-json"] }, (o) => JSON.parse(str((o as Bytes).data)).components.map((c: { purl: string }) => c.purl).join() === "pkg:npm/%40types/node@20.11.5,pkg:npm/react@18.2.0"]]),

  T("dev.shfmt", "Shell Script Formatter", "dev", "Re-indent a shell script by its structure (if/for/while/case/functions), leaving heredocs untouched.",
    [fil("input", ".sh,.bash,.zsh,text/x-shellscript"), nf("indent", 2, { hint: "spaces; 0 = tabs" })],
    (i) => { const f = i.input as Bytes, n = Math.max(0, Math.min(8, Math.round(N(i.indent, 2)))); return file(f.name || "script.sh", shfmt(text(f.data), n ? " ".repeat(n) : "\t"), "text/x-shellscript"); },
    [[{ input: file("a.sh", "#!/bin/sh\nf() {\nif [ -n \"$1\" ]; then\necho \"yes # not comment\"   \nelse\n      for x in 1 2; do\necho $x\ndone\nfi\n}\ncase $1 in\na|b)\necho ab\n;;\n*) echo other ;;\nesac\ncat <<-EOF\n\t  keep   me\n\tEOF\nwhile true; do break; done\necho \\\nnext\n") },
      file("a.sh", "#!/bin/sh\nf() {\n  if [ -n \"$1\" ]; then\n    echo \"yes # not comment\"\n  else\n    for x in 1 2; do\n      echo $x\n    done\n  fi\n}\ncase $1 in\n  a|b)\n    echo ab\n    ;;\n  *) echo other ;;\nesac\ncat <<-EOF\n\t  keep   me\n\tEOF\nwhile true; do break; done\necho \\\n  next\n", "text/x-shellscript")],
      [{ input: file("b.sh", "if x; then\n  y\nfi\n"), indent: 0 }, file("b.sh", "if x; then\n\ty\nfi\n", "text/x-shellscript")]]),
];
