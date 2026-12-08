// File tools: compressors, archives, checksums, duplicates, listings, splitting and rules. A "folder" is the files you
// pick, or a single archive whose entries stand in for the folder's contents.
import { md5, sha1 } from "@noble/hashes/legacy.js";
import { sha256, sha512 } from "@noble/hashes/sha2.js";
import { gzipSync } from "fflate";
import { COMPRESSORS, decompress, gzName, kind, readArchive, readTar, readZip, writeTar, writeZip, type Entry, type Kind } from "./files-media-archive";
import { brotli } from "./files-media-brotli";
import { bzip2 } from "./files-media-bzip2";
import { lz4, lzma, xz } from "./files-media-lz";
import { imageSize, sniff } from "./files-media-sniff";
import { isSqlite, sqliteCounts, sqliteSchema } from "./files-media-sqlite";
import { zstd } from "./files-media-zstd";
import { file, hex, lines, stem, str, tool, utf8, type Bytes, type Field, type Tool } from "./kit";

type Item = { path: string; size: number; dir?: boolean; mtime?: Date; mode?: number; read: () => Uint8Array };

const FILE: Field = { name: "file", kind: "file", label: "File" };
const FOLDER: Field = { name: "files", kind: "files", label: "Folder", hint: "Pick the files, or one zip/tar to stand in for a folder" };
const LEVEL = (v: number, max = 9): Field => ({ name: "level", kind: "number", value: v, hint: `1-${max}` });

/** The picked files as a folder; a single archive is opened and its entries used instead. */
export function folder(files: Bytes[] | undefined): Item[] {
  const list = files ?? [];
  if (list.length === 1) {
    const k = kind(list[0].data, list[0].name);
    if (k && !(COMPRESSORS as readonly string[]).includes(k)) return readArchive(list[0].data, list[0].name);
    if (k && ["tar", "cpio"].includes(kind(decompress(list[0].data, k)) ?? "")) return readArchive(list[0].data, list[0].name);
  }
  return list.map((f) => ({ path: f.name, size: f.data.length, read: () => f.data }));
}
const filesOnly = (items: Item[]) => items.filter((e) => !e.dir);
const safe = (p: string) => !p.startsWith("/") && !/^[a-z]:/i.test(p) && !p.split(/[\\/]/).includes("..");
/** Archive entries as output files: unsafe paths refused, folders flattened into the name, names never collide. */
function extract(entries: Entry[]): Bytes[] {
  const bad = entries.filter((e) => !safe(e.path));
  if (bad.length) throw new Error(`Refusing unsafe paths: ${bad.map((e) => e.path).slice(0, 3).join(", ")}`);
  const used = new Set<string>(), out: Bytes[] = [];
  for (const e of entries) {
    if (e.dir || e.link) continue;
    let n = e.path.replace(/\/+$/, "").replace(/\//g, " ∕ "), k = 1;
    while (used.has(n)) n = `${stem(e.path.split("/").pop()!)} (${++k})${e.path.match(/\.[^./]+$/)?.[0] ?? ""}`;
    used.add(n);
    const data = e.read();
    out.push(file(n, data, sniff(data, n).mime));
  }
  if (!out.length) throw new Error("The archive has no files");
  return out;
}

const KiB = (n: number) => (n / 1024).toFixed(1);
export const human = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : n < 1073741824 ? `${(n / 1048576).toFixed(1)} MB` : `${(n / 1073741824).toFixed(2)} GB`);
const day = (d?: Date) => (d && !isNaN(+d) ? d.toISOString().slice(0, 16).replace("T", " ") : "—");
const modeStr = (m: number | undefined, dir?: boolean) => (dir ? "d" : "-") + (m === undefined ? "?????????" : [6, 3, 0].map((s) => ((m >> s) & 4 ? "r" : "-") + ((m >> s) & 2 ? "w" : "-") + ((m >> s) & 1 ? "x" : "-")).join(""));
const sizeArg = (s: string) => {
  const m = String(s).trim().match(/^(\d+(?:\.\d+)?)\s*([kmg]?)i?b?$/i);
  if (!m) throw new Error(`Size like 500k, 25m or 1g, not "${s}"`);
  return Math.round(Number(m[1]) * 1024 ** "_kmg".indexOf(m[2].toLowerCase() || "_"));
};
const suffix = (i: number) => String.fromCharCode(97 + Math.floor(i / 26) % 26, 97 + (i % 26));
const parts = (n: number) => { if (n > 676) throw new Error(`That makes ${n} pieces; at most 676 (aa-zz)`); return n; };

/** Glob on a name: * ? [abc] {a,b}; patterns with a slash match the whole path. */
export const glob = (g: string) => {
  const re = g.replace(/[.+^$()|\\]/g, "\\$&").replace(/\*\*\/?/g, "\u0000").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]").replace(/\u0000/g, ".*").replace(/\{([^}]*)\}/g, (_, a: string) => `(${a.split(",").join("|")})`);
  const r = new RegExp(`^${re}$`, "i");
  return (path: string) => r.test(g.includes("/") ? path.replace(/\/$/, "") : path.replace(/\/$/, "").split("/").pop()!);
};
function gitignored(items: Item[]) {
  const gi = items.find((e) => e.path === ".gitignore" || /^[^/]+\/\.gitignore$/.test(e.path));
  if (!gi) return () => false;
  const root = gi.path.replace(/\.gitignore$/, ""), rules = lines(str(gi.read())).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  const tests = rules.map((r) => ({ neg: r.startsWith("!"), m: glob(r.replace(/^!/, "").replace(/^\//, "").replace(/\/$/, "")) }));
  return (path: string) => {
    const rel = path.startsWith(root) ? path.slice(root.length) : path;
    let hit = false;
    for (const t of tests) if (rel.split("/").some((_, i, a) => t.m(a.slice(0, i + 1).join("/")) || t.m(a[i]))) hit = !t.neg;
    return hit;
  };
}

const HASHES: Record<number, [string, (d: Uint8Array) => Uint8Array]> = { 32: ["MD5", md5], 40: ["SHA1", sha1], 64: ["SHA256", sha256], 128: ["SHA512", sha512] };
function dupGroups(items: Item[]) {
  const bySize = new Map<number, Item[]>();
  for (const e of filesOnly(items)) bySize.set(e.size, [...(bySize.get(e.size) ?? []), e]);
  const groups: { size: number; sha256: string; files: string[] }[] = [];
  for (const [size, same] of bySize) {
    if (same.length < 2) continue;
    const byHash = new Map<string, Item[]>();
    for (const e of same) { const h = hex(sha256(e.read())); byHash.set(h, [...(byHash.get(h) ?? []), e]); }
    for (const [h, g] of byHash) {
      if (g.length < 2) continue;
      const first = g[0].read(), equal = g.filter((e) => e.read().every((b, i) => b === first[i])); // confirm byte for byte
      if (equal.length > 1) groups.push({ size, sha256: h, files: equal.map((e) => e.path).sort() });
    }
  }
  return groups.sort((a, b) => b.size * b.files.length - a.size * a.files.length);
}

/** Line diff (common prefix/suffix trimmed, LCS in the middle). */
export function diffLines(a: string[], b: string[]) {
  let s = 0, ea = a.length, eb = b.length;
  while (s < ea && s < eb && a[s] === b[s]) s++;
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
  const A = a.slice(s, ea), B = b.slice(s, eb), out: string[] = [];
  if (A.length * B.length > 4e6) return [`@@ line ${s + 1} @@`, ...A.slice(0, 50).map((l) => `- ${l}`), ...B.slice(0, 50).map((l) => `+ ${l}`), "(large change, truncated)"];
  const L = Array.from({ length: A.length + 1 }, () => new Uint32Array(B.length + 1));
  for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  let i = 0, j = 0, line = s + 1, hunk = false;
  while (i < A.length || j < B.length) {
    if (i < A.length && j < B.length && A[i] === B[j]) { i++; j++; line++; hunk = false; continue; }
    if (!hunk) { out.push(`@@ line ${line} @@`); hunk = true; }
    if (i < A.length && (j === B.length || L[i + 1][j] >= L[i][j + 1])) { out.push(`- ${A[i++]}`); line++; }
    else out.push(`+ ${B[j++]}`);
  }
  return out;
}

// Rules: one per line, "condition [and condition…] -> Folder". Conditions: a glob (*.pdf), ext:pdf,docx, type:image,
// larger:10mb, smaller:1kb, name:/regex/, contains:text. First match wins; "* -> Other" catches the rest.
type Rule = { line: string; test: (e: Item) => boolean; to: string };
function parseRules(text: string): Rule[] {
  return lines(text).map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).map((line) => {
    const m = line.match(/^(?:if\s+)?(.+?)\s*(?:->|=>|\bthen\b)\s*(.+)$/i);
    if (!m) throw new Error(`Rule needs "condition -> Folder": ${line}`);
    const conds = m[1].split(/\s+and\s+/i).map((c): ((e: Item) => boolean) => {
      const [k, ...rest] = c.split(":"), v = rest.join(":").trim(), key = k.trim().toLowerCase();
      if (!rest.length) return (e) => glob(c.trim())(e.path);
      if (key === "ext") { const xs = v.toLowerCase().split(/[\s,]+/).map((x) => x.replace(/^\./, "")); return (e) => xs.includes(e.path.split(".").pop()!.toLowerCase()); }
      if (key === "type") return (e) => sniff(e.read(), e.path).mime.startsWith(v.toLowerCase()) || sniff(e.read(), e.path).what.toLowerCase().includes(v.toLowerCase());
      if (key === "larger") { const n = sizeArg(v); return (e) => e.size > n; }
      if (key === "smaller") { const n = sizeArg(v); return (e) => e.size < n; }
      if (key === "name") { const r = v.match(/^\/(.*)\/([a-z]*)$/); const re = r ? new RegExp(r[1], r[2]) : new RegExp(v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"); return (e) => re.test(e.path.split("/").pop()!); }
      if (key === "contains") return (e) => str(e.read()).toLowerCase().includes(v.toLowerCase());
      throw new Error(`Unknown condition "${key}" (use a glob, ext:, type:, larger:, smaller:, name:, contains:)`);
    });
    return { line, test: (e: Item) => conds.every((c) => c(e)), to: m[2].trim().replace(/^\/+|\/+$/g, "") };
  });
}
const plan = (items: Item[], rules: Rule[]) => filesOnly(items).map((e) => { const r = rules.find((x) => x.test(e)); return { file: e.path, folder: r?.to ?? null, rule: r?.line ?? null }; });

function preview(d: Uint8Array, name: string, maxLines = 40) {
  const t = sniff(d, name), head = `${t.what} · ${t.mime} · ${human(d.length)}`;
  if (isSqlite(d)) {
    const s = sqliteSchema(d), { counts } = sqliteCounts(d);
    return [head, "", ...s.filter((x) => x.type === "table").map((x) => `table ${x.name} (${counts[x.name] ?? 0} rows)\n  ${x.sql}`), ...s.filter((x) => x.type !== "table").map((x) => `${x.type} ${x.name}`)].join("\n");
  }
  const k = kind(d, name);
  if (k) {
    const es = readArchive(d, name);
    return [head, `${es.length} entries`, "", ...es.slice(0, 200).map((e) => `${e.dir ? "      dir" : human(e.size).padStart(9)}  ${e.path}`), es.length > 200 ? `… ${es.length - 200} more` : ""].join("\n").trim();
  }
  const dim = imageSize(d);
  if (dim) return `${head} · ${dim[0]}×${dim[1]} px`;
  if (t.mime.startsWith("text/") || /json|xml|yaml|subrip|svg/.test(t.mime)) {
    const ls = lines(str(d));
    return [head, `${ls.length} lines`, "", ...ls.slice(0, maxLines), ls.length > maxLines ? `… ${ls.length - maxLines} more lines` : ""].join("\n").trim();
  }
  const rows: string[] = [];
  for (let i = 0; i < Math.min(d.length, 256); i += 16) {
    const b = d.subarray(i, i + 16);
    rows.push(`${i.toString(16).padStart(8, "0")}  ${Array.from(b, (x) => x.toString(16).padStart(2, "0")).join(" ").padEnd(47)}  ${Array.from(b, (x) => (x >= 32 && x < 127 ? String.fromCharCode(x) : ".")).join("")}`);
  }
  return [head, "", ...rows].join("\n");
}

function compare(a: Bytes, b: Bytes) {
  if (isSqlite(a.data) && isSqlite(b.data)) {
    const sa = new Map(sqliteSchema(a.data).map((x) => [`${x.type} ${x.name}`, x.sql])), sb = new Map(sqliteSchema(b.data).map((x) => [`${x.type} ${x.name}`, x.sql]));
    const out: string[] = [];
    for (const [k, v] of sa) if (!sb.has(k)) out.push(`- ${k}`); else if (sb.get(k) !== v) out.push(`~ ${k}`, ...diffLines(v.split(/,\s*/), sb.get(k)!.split(/,\s*/)).map((l) => `    ${l}`));
    for (const k of sb.keys()) if (!sa.has(k)) out.push(`+ ${k}`);
    return out.length ? `Schemas differ:\n${out.join("\n")}` : "Schemas are identical";
  }
  const ka = kind(a.data, a.name), kb = kind(b.data, b.name);
  if (ka && kb) return diffFolders(folder([a]), folder([b]));
  const ta = sniff(a.data, a.name), tb = sniff(b.data, b.name);
  if (ta.mime.startsWith("text/") && tb.mime.startsWith("text/") || (/json|xml|yaml|svg/.test(ta.mime) && /json|xml|yaml|svg/.test(tb.mime))) {
    const d = diffLines(lines(str(a.data)), lines(str(b.data)));
    return d.length ? `--- ${a.name}\n+++ ${b.name}\n${d.join("\n")}` : "The documents are identical";
  }
  if (a.data.length === b.data.length && a.data.every((x, i) => x === b.data[i])) return "The files are identical";
  let first = -1, n = 0;
  for (let i = 0; i < Math.max(a.data.length, b.data.length); i++) if (a.data[i] !== b.data[i]) { if (first < 0) first = i; n++; }
  return `The files differ: ${human(a.data.length)} vs ${human(b.data.length)}, first difference at byte ${first}, ${n} bytes differ`;
}

function diffFolders(A: Item[], B: Item[]) {
  const a = new Map(filesOnly(A).map((e) => [e.path, e])), b = new Map(filesOnly(B).map((e) => [e.path, e]));
  const onlyA = [...a.keys()].filter((p) => !b.has(p)).sort(), onlyB = [...b.keys()].filter((p) => !a.has(p)).sort();
  const both = [...a.keys()].filter((p) => b.has(p)).sort(), differ = both.filter((p) => { const x = a.get(p)!, y = b.get(p)!; if (x.size !== y.size) return true; const u = x.read(), v = y.read(); return u.some((c, i) => c !== v[i]); });
  return [`${both.length - differ.length} same · ${differ.length} differ · ${onlyA.length} only in A · ${onlyB.length} only in B`, ...differ.map((p) => `differs: ${p}`), ...onlyA.map((p) => `only in A: ${p}`), ...onlyB.map((p) => `only in B: ${p}`)].join("\n");
}

const listing = (items: Item[]) => items.slice().sort((x, y) => x.path.localeCompare(y.path)).map((e) => ({ name: e.path, type: e.dir ? "dir" : "file", size: e.size, mode: e.mode !== undefined ? (e.mode & 0o7777).toString(8) : null, modified: e.mtime && !isNaN(+e.mtime) ? e.mtime.toISOString() : null }));

function tree(items: Item[], depth: number) {
  type Node = { kids: Map<string, Node>; size: number; dir: boolean };
  const root: Node = { kids: new Map(), size: 0, dir: true };
  for (const e of items) {
    const parts = e.path.replace(/\/$/, "").split("/").filter((p) => p !== ".git");
    if (e.path.split("/").includes(".git")) continue;
    let n = root;
    parts.forEach((p, i) => {
      if (!n.kids.has(p)) n.kids.set(p, { kids: new Map(), size: 0, dir: i < parts.length - 1 || !!e.dir });
      n = n.kids.get(p)!;
      if (i === parts.length - 1 && !e.dir) n.size = e.size;
    });
  }
  const out: string[] = ["."];
  const walk = (n: Node, pre: string, d: number) => {
    const ks = [...n.kids.entries()].sort(([a, x], [b, y]) => Number(y.dir) - Number(x.dir) || a.localeCompare(b));
    ks.forEach(([name, k], i) => {
      const last = i === ks.length - 1;
      out.push(`${pre}${last ? "└── " : "├── "}${name}${k.dir ? "/" : ` (${human(k.size)})`}`);
      if (k.dir && d < depth) walk(k, pre + (last ? "    " : "│   "), d + 1);
    });
  };
  walk(root, "", 1);
  return out.join("\n");
}

const within = (s: string) => {
  const m = String(s).trim().match(/^(\d+(?:\.\d+)?)\s*(s|sec|min|m|h|d|w)\w*$/i);
  if (!m) throw new Error(`Span like 30min, 2h, 1d or 2w, not "${s}"`);
  return Number(m[1]) * { s: 1e3, sec: 1e3, min: 6e4, m: 6e4, h: 36e5, d: 864e5, w: 6048e5 }[m[2].toLowerCase() as "s"];
};

const ENC: Record<string, [string, (d: Uint8Array, level: number) => Uint8Array, string]> = {
  gz: ["gzip", (d, l) => gzipSync(d, { level: Math.max(0, Math.min(9, l)) as 6 }), "application/gzip"],
  bz2: ["bzip2", bzip2, "application/x-bzip2"],
  xz: ["xz", xz, "application/x-xz"],
  zst: ["zstd", zstd, "application/zstd"],
  lz4: ["LZ4", (d) => lz4(d), "application/x-lz4"],
  lzma: ["LZMA", lzma, "application/x-lzma"],
  br: ["Brotli", brotli, "application/x-brotli"],
};

function compressTool(id: string, ext: string, name: string, summary: string, level?: [number, number]): Tool {
  const enc = ENC[ext][1], dec = (b: Uint8Array) => decompress(b, ext as Kind);
  const sample = file("notes.txt", "Hello, hello, hello! ".repeat(40) + "Utopia runs tools on the phone.\n");
  return tool({
    id, name, summary, group: "files", in: [FILE, ...(level ? [LEVEL(level[0], level[1])] : [])],
    run: (i) => { const f = i.file as Bytes; return file(`${f.name}.${ext}`, ext === "gz" ? gzipSync(f.data, { level: Math.max(0, Math.min(9, i.level ?? 6)) as 6, filename: f.name }) : enc(f.data, i.level ?? level?.[0] ?? 0), ENC[ext][2]); },
    tests: [
      [{ file: sample, level: level?.[0] }, (o) => { const b = o as Bytes; return b.name === `notes.txt.${ext}` && b.data.length < sample.data.length && str(dec(b.data)) === str(sample.data); }],
      [{ file: file("empty.bin", new Uint8Array(0)), level: level?.[1] }, (o) => dec((o as Bytes).data).length === 0],
    ],
  });
}

function decompressTool(id: string, ext: string, name: string, summary: string, sampleData: () => Uint8Array): Tool {
  return tool({
    id, name, summary, group: "files", in: [FILE],
    run: (i) => {
      const f = i.file as Bytes, k = kind(f.data, f.name);
      if (k && k !== ext) throw new Error(`This is ${k ? `a ${k} file` : "not a recognised compressed file"}, not .${ext}`);
      const out = decompress(f.data, ext as Kind), n = (ext === "gz" && gzName(f.data)) || (f.name.toLowerCase().endsWith(`.${ext}`) ? f.name.slice(0, -ext.length - 1) : `${f.name}.out`);
      return file(n, out, sniff(out, n).mime);
    },
    tests: [
      [{ file: file(`data.txt.${ext}`, sampleData()) }, (o) => (o as Bytes).name === "data.txt" && str((o as Bytes).data) === "Unpacked on the phone. ".repeat(20)],
      [{ file: file("download", sampleData()) }, (o) => (o as Bytes).name === (ext === "gz" ? "data.txt" : "download.out") && (o as Bytes).data.length === SAMPLE.length],
    ],
  });
}
const SAMPLE = utf8("Unpacked on the phone. ".repeat(20));

const archiveSample = () => writeZip([{ path: "docs/readme.txt", data: utf8("read me\n") }, { path: "docs/", dir: true }, { path: "photo.png", data: Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 3) }]);
const tarSample = () => writeTar([{ path: "a.txt", data: utf8("alpha"), mtime: new Date(Date.UTC(2024, 0, 2)) }, { path: "sub/", dir: true, mtime: new Date(Date.UTC(2024, 0, 3)) }, { path: "sub/b.txt", data: utf8("bravo bravo"), mtime: new Date(Date.UTC(2024, 0, 3)) }]);
const pick = (...f: [string, string | Uint8Array][]) => f.map(([n, d]) => file(n, d));
const outNames = (o: unknown) => (o as Bytes[]).map((b) => b.name).sort().join("|");

export const tools: Tool[] = [
  compressTool("files.gzip", "gz", "Gzip", "Compress a file to .gz (deflate).", [6, 9]),
  compressTool("files.bzip2", "bz2", "Bzip2", "Compress a file to .bz2 with block sorting (smaller, slower).", [9, 9]),
  compressTool("files.xz", "xz", "XZ", "Compress a file to .xz (LZMA2).", [6, 9]),
  compressTool("files.lzma", "lzma", "LZMA", "Compress a file to legacy .lzma (LZMA1).", [6, 9]),
  compressTool("files.zstd", "zst", "Zstandard", "Compress a file to .zst (fast LZ77 with FSE-coded sequences).", [3, 19]),
  compressTool("files.lz4", "lz4", "LZ4", "Compress a file to .lz4 (fastest)."),
  compressTool("files.brotli", "br", "Brotli", "Compress a file to .br (web compression).", [11, 11]),
  decompressTool("files.gunzip", "gz", "Gunzip", "Decompress a .gz file.", () => gzipSync(SAMPLE, { filename: "data.txt" })),
  decompressTool("files.bunzip2", "bz2", "Bunzip2", "Decompress a .bz2 file.", () => bzip2(SAMPLE)),
  decompressTool("files.unxz", "xz", "Unxz", "Decompress a .xz file.", () => xz(SAMPLE)),
  decompressTool("files.unlzma", "lzma", "Unlzma", "Decompress a legacy .lzma file.", () => lzma(SAMPLE)),
  decompressTool("files.unzstd", "zst", "Unzstd", "Decompress a .zst file.", () => zstd(SAMPLE)),
  decompressTool("files.unlz4", "lz4", "Unlz4", "Decompress a .lz4 file.", () => lz4(SAMPLE)),
  decompressTool("files.unbrotli", "br", "Unbrotli", "Decompress a .br file (dictionary references included).", () => brotli(SAMPLE)),

  tool({
    id: "files.archive-list", name: "List Archive", summary: "Entries of zip, tar(.gz/.bz2/.xz/.zst), ar/deb, cpio, ISO and cab archives.", group: "files", in: [{ ...FILE, label: "Archive" }],
    run: (i) => { const f = i.file as Bytes, es = readArchive(f.data, f.name); return [...es.map((e) => `${e.dir ? "dir".padStart(10) : String(e.size).padStart(10)}  ${day(e.mtime)}  ${e.path}${e.link ? ` -> ${e.link}` : ""}`), `${es.filter((e) => !e.dir).length} files, ${human(es.reduce((n, e) => n + e.size, 0))}`].join("\n"); },
    tests: [[{ file: file("a.zip", archiveSample()) }, (o) => /\s8 .* docs\/readme\.txt/.test(String(o)) && /2 files/.test(String(o))], [{ file: file("t.tar.xz", xz(tarSample())) }, (o) => /sub\/b\.txt/.test(String(o)) && /2 files, 16 B/.test(String(o))]],
  }),
  tool({
    id: "files.archive-extract", name: "Extract Archive", summary: "Unpack zip, tar(.gz/.bz2/.xz/.zst/.lz4), ar/deb, cpio, ISO or cab; unsafe paths are refused.", group: "files", in: [{ ...FILE, label: "Archive" }],
    run: (i) => extract(readArchive((i.file as Bytes).data, (i.file as Bytes).name)),
    tests: [[{ file: file("a.zip", archiveSample()) }, (o) => outNames(o) === "docs ∕ readme.txt|photo.png"], [{ file: file("t.tgz", gzipSync(tarSample())) }, (o) => outNames(o) === "a.txt|sub ∕ b.txt" && str((o as Bytes[])[1].data) === "bravo bravo"]],
  }),
  tool({
    id: "files.tar-list", name: "List Tar", summary: "Entries of a tar archive, compressed or not.", group: "files", in: [{ ...FILE, label: "Tar archive" }],
    run: (i) => { const f = i.file as Bytes, k = kind(f.data, f.name), d = k && k !== "tar" ? decompress(f.data, k) : f.data; return readTar(d).map((e) => `${modeStr(e.mode, e.dir)} ${String(e.size).padStart(9)}  ${day(e.mtime)}  ${e.path}`).join("\n"); },
    tests: [[{ file: file("t.tar", tarSample()) }, "-rw-r--r--         5  2024-01-02 00:00  a.txt\ndrwxr-xr-x         0  2024-01-03 00:00  sub/\n-rw-r--r--        11  2024-01-03 00:00  sub/b.txt"], [{ file: file("t.tar.bz2", bzip2(tarSample())) }, (o) => String(o).split("\n").length === 3]],
  }),
  tool({
    id: "files.tar-extract", name: "Extract Tar", summary: "Unpack a tar archive (any compression); absolute and .. paths are refused.", group: "files", in: [{ ...FILE, label: "Tar archive" }],
    run: (i) => { const f = i.file as Bytes, k = kind(f.data, f.name), d = k && k !== "tar" ? decompress(f.data, k) : f.data; return extract(readTar(d)); },
    tests: [
      [{ file: file("t.tar.zst", zstd(tarSample())) }, (o) => outNames(o) === "a.txt|sub ∕ b.txt"],
      [{ file: file("long.tar", writeTar([{ path: `deep/${"n".repeat(120)}é.txt`, data: utf8("x") }])) }, (o) => outNames(o) === `deep ∕ ${"n".repeat(120)}é.txt`],
    ],
  }),
  tool({
    id: "files.tar-create", name: "Create Tar", summary: "Archive files as .tar, .tar.gz, .tar.bz2, .tar.xz, .tar.zst, .tar.lz4 or .tar.br — compression follows the name.", group: "files",
    in: [{ ...FOLDER, label: "Files" }, { name: "name", label: "Archive name", value: "archive.tar.gz" }],
    run: (i) => {
      const name = String(i.name || "archive.tar.gz"), tar = writeTar(folder(i.files).map((e) => ({ path: e.path, data: e.dir ? undefined : e.read(), dir: e.dir, mtime: e.mtime, mode: e.mode })));
      const ext = name.match(/\.(?:tar\.)?(gz|tgz|bz2|tbz2?|xz|txz|zst|tzst|lz4|br|lzma)$/i)?.[1].toLowerCase().replace(/^t(gz)$/, "$1").replace(/^tbz2?$/, "bz2").replace(/^txz$/, "xz").replace(/^tzst$/, "zst");
      if (!ext && !/\.tar$/i.test(name)) throw new Error("Name it .tar, .tar.gz, .tar.bz2, .tar.xz, .tar.zst, .tar.lz4 or .tar.br");
      return file(name, ext ? ENC[ext][1](tar, ext === "zst" ? 3 : ext === "br" ? 9 : 6) : tar, ext ? ENC[ext][2] : "application/x-tar");
    },
    tests: [
      [{ files: pick(["a.txt", "alpha"], ["b.txt", "bravo"]), name: "two.tar.xz" }, (o) => (o as Bytes).name === "two.tar.xz" && readTar(decompress((o as Bytes).data, "xz")).map((e) => `${e.path}=${str(e.read())}`).join() === "a.txt=alpha,b.txt=bravo"],
      [{ files: pick(["a.txt", "alpha"]), name: "one.tar" }, (o) => readTar((o as Bytes).data)[0].size === 5],
    ],
  }),
  tool({
    id: "files.zip", name: "Zip Files", summary: "Make a .zip of the picked files, stored by file name.", group: "files", in: [{ ...FOLDER, label: "Files" }, { name: "name", label: "Zip name", value: "archive.zip" }],
    run: (i) => file(String(i.name || "archive.zip").replace(/(\.zip)?$/i, ".zip"), writeZip((i.files as Bytes[]).map((f) => ({ path: f.name.split("/").pop()!, data: f.data })))),
    tests: [[{ files: pick(["a.txt", "alpha ".repeat(50)], ["b.txt", "bravo"]), name: "pair" }, (o) => (o as Bytes).name === "pair.zip" && readZip((o as Bytes).data).map((e) => `${e.path}:${str(e.read()).length}`).join() === "a.txt:300,b.txt:5"],
      [{ files: pick(["notes.md", ""]), name: "Backup.ZIP" }, (o) => (o as Bytes).name === "Backup.zip" && readZip((o as Bytes).data)[0].size === 0]],
  }),
  tool({
    id: "files.zip-folder-mac", name: "Zip Folder", summary: "A Finder-style zip that keeps the folder itself (folder/…, with directory entries).", group: "files",
    in: [FOLDER, { name: "folder", label: "Folder name", value: "Folder" }],
    run: (i) => {
      const top = String(i.folder || "Folder").replace(/[/\\]/g, "-"), items = folder(i.files), dirs = new Set<string>([`${top}/`]);
      for (const e of items) { const p = e.path.split("/"); for (let k = 1; k < p.length; k++) dirs.add(`${top}/${p.slice(0, k).join("/")}/`); }
      return file(`${top}.zip`, writeZip([...[...dirs].sort().map((path) => ({ path, dir: true })), ...filesOnly(items).map((e) => ({ path: `${top}/${e.path}`, data: e.read(), mtime: e.mtime }))]), "application/zip");
    },
    tests: [[{ files: pick(["a.txt", "alpha"], ["b.txt", "bravo"]), folder: "Trip" }, (o) => readZip((o as Bytes).data).map((e) => e.path).join() === "Trip/,Trip/a.txt,Trip/b.txt"], [{ files: [file("t.tar", tarSample())], folder: "Box" }, (o) => readZip((o as Bytes).data).map((e) => e.path).join() === "Box/,Box/sub/,Box/a.txt,Box/sub/b.txt"]],
  }),
  tool({
    id: "files.unzip", name: "Unzip", summary: "Extract every file from a .zip (never overwrites: clashing names get a number).", group: "files", in: [{ ...FILE, label: "Zip" }],
    run: (i) => extract(readZip((i.file as Bytes).data)),
    tests: [
      [{ file: file("a.zip", archiveSample()) }, (o) => outNames(o) === "docs ∕ readme.txt|photo.png" && str((o as Bytes[])[0].data) === "read me\n"],
      [{ file: file("dup.zip", writeZip([{ path: "a.txt", data: utf8("1") }, { path: "a.txt", data: utf8("2") }, { path: "d/", dir: true }])) }, (o) => outNames(o) === "a (2).txt|a.txt" && str((o as Bytes[])[1].data) === "2"],
    ],
  }),
  tool({
    id: "zip-tool", name: "ZIP Extractor", summary: "Open a zip and take out its files.", group: "files", in: [{ ...FILE, label: "Zip" }],
    run: (i) => extract(readZip((i.file as Bytes).data)),
    tests: [
      [{ file: file("pair.zip", writeZip([{ path: "x/a.txt", data: utf8("1") }, { path: "y/a.txt", data: utf8("2") }])) }, (o) => outNames(o) === "x ∕ a.txt|y ∕ a.txt"],
      [{ file: file("big.zip", writeZip([{ path: "z.bin", data: new Uint8Array(70000).fill(7) }], 9)) }, (o) => (o as Bytes[])[0].data.length === 70000 && (o as Bytes[])[0].data.every((x) => x === 7)],
    ],
  }),
  tool({
    id: "files.zip-test", name: "Test Zip", summary: "Decompress every entry of a zip and check its CRC.", group: "files", in: [{ ...FILE, label: "Zip" }],
    run: (i) => {
      const es = readZip((i.file as Bytes).data).filter((e) => !e.dir), bad: string[] = [];
      const rows = es.map((e) => { try { e.read(); return `OK      ${e.path}`; } catch (err) { bad.push(e.path); return `FAILED  ${e.path}: ${(err as Error).message}`; } });
      return [...rows, bad.length ? `${bad.length} of ${es.length} entries failed` : `All ${es.length} entries OK`].join("\n");
    },
    tests: [
      [{ file: file("a.zip", archiveSample()) }, "OK      docs/readme.txt\nOK      photo.png\nAll 2 entries OK"],
      [{ file: file("bad.zip", (() => { const z = writeZip([{ path: "a.txt", data: utf8("aaaa") }], 0); z[35] ^= 1; return z; })()) }, (o) => /FAILED  a\.txt: a\.txt: CRC mismatch/.test(String(o)) && /1 of 1 entries failed/.test(String(o))],
    ],
  }),

  tool({
    id: "files.checksum-manifest", name: "Checksum Manifest", summary: "SHA-256 of each file in shasum format (hash, two spaces, name).", group: "files", in: [FOLDER],
    run: (i) => filesOnly(folder(i.files)).map((e) => `${hex(sha256(e.read()))}  ${e.path}`).join("\n"),
    tests: [[{ files: pick(["abc.txt", "abc"], ["empty", ""]) }, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad  abc.txt\ne3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855  empty"],
      [{ files: [file("t.tar", tarSample())] }, (o) => /^[0-9a-f]{64} {2}a\.txt\n[0-9a-f]{64} {2}sub\/b\.txt$/.test(String(o))]],
  }),
  tool({
    id: "files.checksum-verify", name: "Verify Checksums", summary: "Check files against a shasum/md5sum manifest (MD5, SHA-1, SHA-256 or SHA-512); lists OK / FAILED / MISSING.", group: "files",
    in: [{ name: "manifest", kind: "file", label: "Manifest" }, FOLDER],
    run: (i) => {
      const have = new Map(filesOnly(folder(i.files)).map((e) => [e.path, e])), byBase = new Map([...have.values()].map((e) => [e.path.split("/").pop()!, e]));
      const rows = lines(str((i.manifest as Bytes).data)).map((l) => l.trim()).filter(Boolean).map((l) => {
        const gnu = l.match(/^([0-9a-f]{32,128})\s+\*?(.+)$/i), bsd = l.match(/^\w+\s*\((.+)\)\s*=\s*([0-9a-f]+)$/i);
        if (!gnu && !bsd) return `SKIPPED  ${l}`;
        const [want, name] = gnu ? [gnu[1], gnu[2]] : [bsd![2], bsd![1]], h = HASHES[want.length];
        const e = have.get(name) ?? byBase.get(name.split("/").pop()!);
        if (!h) return `SKIPPED  ${name} (unknown hash length)`;
        if (!e) return `MISSING  ${name}`;
        return hex(h[1](e.read())) === want.toLowerCase() ? `OK       ${name}` : `FAILED   ${name}`;
      });
      const bad = rows.filter((r) => !r.startsWith("OK")).length;
      return [...rows, bad ? `${bad} problem(s)` : `All ${rows.length} OK`].join("\n");
    },
    tests: [
      [{ manifest: file("SHA256SUMS", "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad  abc.txt\n900150983cd24fb0d6963f7d28e17f72  abc.txt\n0000000000000000000000000000000000000000000000000000000000000000  abc.txt\ne3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855  gone.txt"), files: pick(["abc.txt", "abc"]) }, "OK       abc.txt\nOK       abc.txt\nFAILED   abc.txt\nMISSING  gone.txt\n2 problem(s)"],
      [{ manifest: file("bsd.txt", "SHA256 (abc.txt) = ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"), files: pick(["abc.txt", "abc"]) }, "OK       abc.txt\nAll 1 OK"],
    ],
  }),
  tool({
    id: "files.duplicates", name: "Find Duplicates", summary: "Groups of byte-identical files (nothing is deleted).", group: "files", in: [FOLDER],
    run: (i) => dupGroups(folder(i.files)),
    tests: [[{ files: pick(["a.txt", "same"], ["b.txt", "same"], ["c.txt", "diff"], ["d.txt", "Same"]) }, [{ size: 4, sha256: hex(sha256(utf8("same"))), files: ["a.txt", "b.txt"] }]], [{ files: pick(["a", "1"], ["b", "2"]) }, []]],
  }),
  tool({
    id: "files.duplicate-sets", name: "Duplicate Sets", summary: "Sets of identical files, compared byte for byte; lists only.", group: "files", in: [FOLDER],
    run: (i) => { const g = dupGroups(folder(i.files)); return g.length ? g.map((x, k) => `Set ${k + 1} (${human(x.size)} each):\n${x.files.map((f) => `  ${f}`).join("\n")}`).join("\n\n") : "No duplicates"; },
    tests: [[{ files: pick(["a.txt", "xyz"], ["b.txt", "xyz"], ["c.txt", "xyz"], ["d.txt", "q"]) }, "Set 1 (3 B each):\n  a.txt\n  b.txt\n  c.txt"], [{ files: pick(["a", "1"]) }, "No duplicates"]],
  }),
  tool({
    id: "files.duplicates-summary", name: "Duplicates Summary", summary: "How many duplicate files there are and how much space the extra copies use.", group: "files", in: [FOLDER],
    run: (i) => { const g = dupGroups(folder(i.files)), extra = g.reduce((n, x) => n + x.files.length - 1, 0), waste = g.reduce((n, x) => n + x.size * (x.files.length - 1), 0); return `${extra} duplicate file(s) in ${g.length} set(s), using ${human(waste)} that could be freed`; },
    tests: [[{ files: pick(["a", "12345"], ["b", "12345"], ["c", "12345"], ["d", "zz"], ["e", "zz"]) }, "3 duplicate file(s) in 2 set(s), using 12 B that could be freed"], [{ files: pick(["a", "1"], ["b", "2"]) }, (o) => /^0 duplicate/.test(String(o))]],
  }),
  tool({
    id: "files.diff-folders", name: "Compare Folders", summary: "Which files differ or exist on one side only.", group: "files", in: [{ ...FOLDER, name: "a", label: "Folder A" }, { ...FOLDER, name: "b", label: "Folder B" }],
    run: (i) => diffFolders(folder(i.a), folder(i.b)),
    tests: [[{ a: pick(["same", "1"], ["changed", "a"], ["old", "x"]), b: pick(["same", "1"], ["changed", "b"], ["new", "y"]) }, "1 same · 1 differ · 1 only in A · 1 only in B\ndiffers: changed\nonly in A: old\nonly in B: new"], [{ a: [file("a.zip", archiveSample())], b: [file("b.tar", writeTar([{ path: "photo.png", data: new Uint8Array(3) }]))] }, (o) => /0 same · 1 differ · 1 only in A · 0 only in B/.test(String(o))]],
  }),
  tool({
    id: "files.disk-usage", name: "Disk Usage", summary: "Size (KiB) of each top-level item, biggest first.", group: "files", in: [FOLDER],
    run: (i) => { const sizes = new Map<string, number>(); let total = 0; for (const e of filesOnly(folder(i.files))) { const top = e.path.split("/")[0] + (e.path.includes("/") ? "/" : ""); sizes.set(top, (sizes.get(top) ?? 0) + e.size); total += e.size; } return [...[...sizes].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${KiB(v).padStart(10)}  ${k}`), `${KiB(total).padStart(10)}  total (KiB)`].join("\n"); },
    tests: [[{ files: [file("t.tar", writeTar([{ path: "big/a", data: new Uint8Array(3072) }, { path: "big/b", data: new Uint8Array(1024) }, { path: "small", data: new Uint8Array(512) }]))] }, "       4.0  big/\n       0.5  small\n       4.5  total (KiB)"], [{ files: pick(["x", "a".repeat(2048)]) }, "       2.0  x\n       2.0  total (KiB)"]],
  }),
  tool({
    id: "files.find", name: "Find Files", summary: "Files whose name matches a glob (* ? [ab] {x,y}); honours a .gitignore inside the folder.", group: "files", in: [FOLDER, { name: "glob", value: "*.pdf" }],
    run: (i) => { const items = folder(i.files), ign = gitignored(items), m = glob(String(i.glob || "*")); return filesOnly(items).filter((e) => m(e.path) && !ign(e.path)).map((e) => e.path).sort().join("\n") || "No matches"; },
    tests: [[{ files: [file("p.zip", writeZip([{ path: ".gitignore", data: utf8("build/\n*.log\n") }, { path: "src/report-1.pdf", data: utf8("1") }, { path: "build/report-2.pdf", data: utf8("2") }, { path: "notes.txt", data: utf8("n") }, { path: "debug.log", data: utf8("l") }]))], glob: "report-*.pdf" }, "src/report-1.pdf"], [{ files: pick(["A.TXT", ""], ["b.md", ""]), glob: "*.{txt,md}" }, "A.TXT\nb.md"]],
  }),
  tool({
    id: "files.find-by-extension", name: "Find by Extension", summary: "Files with a given extension.", group: "files", in: [FOLDER, { name: "ext", label: "Extension", value: "jpg", hint: "without the dot" }],
    run: (i) => { const x = String(i.ext ?? "").replace(/^\./, "").toLowerCase(); return filesOnly(folder(i.files)).filter((e) => e.path.toLowerCase().endsWith(`.${x}`)).map((e) => e.path).sort().join("\n") || "No matches"; },
    tests: [[{ files: pick(["a.JPG", ""], ["b.jpeg", ""], ["c.jpg", ""]), ext: ".jpg" }, "a.JPG\nc.jpg"], [{ files: [file("t.tar", tarSample())], ext: "txt" }, "a.txt\nsub/b.txt"]],
  }),
  tool({
    id: "files.find-empty", name: "Find Empty", summary: "Empty files and empty folders.", group: "files", in: [FOLDER],
    run: (i) => {
      const items = folder(i.files), dirs = items.filter((e) => e.dir).map((e) => e.path.replace(/\/?$/, "/")), empty = dirs.filter((d) => !items.some((e) => e.path !== d && e.path.replace(/\/?$/, e.dir ? "/" : "").startsWith(d)));
      const files = filesOnly(items).filter((e) => e.size === 0).map((e) => e.path);
      return [...files.map((f) => `empty file:   ${f}`), ...empty.map((d) => `empty folder: ${d}`)].join("\n") || "Nothing empty";
    },
    tests: [[{ files: [file("t.tar", writeTar([{ path: "full/a", data: utf8("x") }, { path: "full/", dir: true }, { path: "hollow/", dir: true }, { path: "zero", data: new Uint8Array(0) }]))] }, "empty file:   zero\nempty folder: hollow/"]],
  }),
  tool({
    id: "files.list", name: "List Files", summary: "Long listing (mode, size, date, name), hidden files included.", group: "files", in: [FOLDER],
    run: (i) => listing(folder(i.files)).map((e) => `${modeStr(e.mode ? parseInt(e.mode, 8) : undefined, e.type === "dir")} ${String(e.size).padStart(9)}  ${e.modified ? e.modified.slice(0, 16).replace("T", " ") : "—".padEnd(16)}  ${e.name}`).join("\n"),
    tests: [[{ files: pick([".hidden", "h"], ["b.txt", "bb"]) }, "-?????????         1  —                 .hidden\n-?????????         2  —                 b.txt"]],
  }),
  tool({
    id: "files.list-json", name: "List Files (JSON)", summary: "The folder listing as JSON: name, type, size, mode, modified.", group: "files", in: [FOLDER],
    run: (i) => listing(folder(i.files)),
    tests: [[{ files: [file("t.tar", tarSample())] }, (o) => JSON.stringify((o as unknown[])[0]) === '{"name":"a.txt","type":"file","size":5,"mode":"644","modified":"2024-01-02T00:00:00.000Z"}' && (o as unknown[]).length === 3]],
  }),
  tool({
    id: "files.tree", name: "Folder Tree", summary: "Indented tree of a folder (.git skipped).", group: "files", in: [FOLDER, { name: "depth", kind: "number", value: 3 }],
    run: (i) => tree(folder(i.files), Math.max(1, i.depth ?? 3)),
    tests: [[{ files: [file("t.zip", writeZip([{ path: "src/app/main.ts", data: utf8("x") }, { path: "README", data: utf8("hi") }, { path: ".git/HEAD", data: utf8("ref") }]))], depth: 2 }, ".\n├── src/\n│   └── app/\n└── README (2 B)"], [{ files: pick(["b", "1"], ["a", "22"]), depth: 1 }, ".\n├── a (2 B)\n└── b (1 B)"]],
  }),
  tool({
    id: "files.recently-changed", name: "Recently Changed", summary: "Entries of an archive or backup modified within a time span (30min, 2h, 1d, 2w) before now.", group: "files",
    in: [{ ...FOLDER, hint: "Pick a zip/tar: picked loose files carry no dates" }, { name: "within", value: "1d" }],
    run: (i) => {
      const items = filesOnly(folder(i.files)), span = within(i.within ?? "1d"), now = Date.now();
      if (!items.some((e) => e.mtime)) throw new Error("These files carry no modification dates; pick a zip or tar archive instead");
      return items.filter((e) => e.mtime && now - +e.mtime <= span && +e.mtime <= now + 6e4).sort((a, b) => +b.mtime! - +a.mtime!).map((e) => `${day(e.mtime)}  ${e.path}`).join("\n") || "Nothing changed in that span";
    },
    tests: [[{ files: [file("t.tar", writeTar([{ path: "new.txt", data: utf8("n"), mtime: new Date(Date.now() - 3600e3) }, { path: "old.txt", data: utf8("o"), mtime: new Date(Date.now() - 864e6) }]))], within: "2h" }, (o) => /new\.txt$/.test(String(o)) && !/old/.test(String(o))], [{ files: [file("t.tar", writeTar([{ path: "old.txt", data: utf8("o"), mtime: new Date(0) }]))], within: "1w" }, "Nothing changed in that span"]],
  }),
  tool({
    id: "files.rename", name: "Rename Files", summary: "Rename files with a regex (\\1 for groups). Dry run lists the plan; apply returns renamed copies and refuses clashes.", group: "files",
    in: [{ ...FOLDER, label: "Files" }, { name: "pattern", value: "^IMG_(\\d+)" }, { name: "replacement", value: "photo-\\1" }, { name: "apply", kind: "bool", value: false }],
    run: (i) => {
      const re = new RegExp(String(i.pattern ?? "")), rep = String(i.replacement ?? "").replace(/\\(\d)/g, "$$$1").replace(/\\g<(\d+)>/g, "$$$1"), fs = i.files as Bytes[];
      const plan = fs.map((f) => ({ from: f.name, to: f.name.replace(re, rep) })), names = plan.map((p) => p.to), clash = names.filter((n, k) => names.indexOf(n) !== k);
      if (clash.length || names.some((n) => !n)) throw new Error(`Renaming would clash: ${[...new Set(clash)].join(", ") || "empty name"}`);
      return i.apply ? fs.map((f, k) => file(plan[k].to, f.data, f.mime)) : plan.filter((p) => p.from !== p.to);
    },
    tests: [[{ files: pick(["IMG_001.jpg", "a"], ["IMG_002.jpg", "b"], ["x.txt", "c"]), pattern: "^IMG_(\\d+)", replacement: "trip-\\1" }, [{ from: "IMG_001.jpg", to: "trip-001.jpg" }, { from: "IMG_002.jpg", to: "trip-002.jpg" }]], [{ files: pick(["IMG_001.jpg", "a"]), pattern: "^IMG_(\\d+)", replacement: "trip-\\1", apply: true }, (o) => outNames(o) === "trip-001.jpg"]],
  }),
  tool({
    id: "files.split-bytes", name: "Split File", summary: "Cut a file into fixed-size pieces (nameaa, nameab, …); join them again with Join Files.", group: "files",
    in: [FILE, { name: "size", label: "Piece size", value: "25m", hint: "e.g. 500k, 25m, 1g" }, { name: "prefix", hint: "default: the file name + ." }],
    run: (i) => { const f = i.file as Bytes, n = sizeArg(i.size ?? "25m"), pre = String(i.prefix || `${f.name}.`), count = parts(Math.max(1, Math.ceil(f.data.length / n))); return Array.from({ length: count }, (_, k) => file(pre + suffix(k), f.data.slice(k * n, (k + 1) * n))); },
    tests: [[{ file: file("v.bin", Uint8Array.from({ length: 2500 }, (_, k) => k & 255)), size: "1k" }, (o) => outNames(o) === "v.bin.aa|v.bin.ab|v.bin.ac" && (o as Bytes[])[2].data.length === 452 && (o as Bytes[])[1].data[0] === 0], [{ file: file("v", "abc"), size: "2", prefix: "p" }, (o) => outNames(o) === "paa|pab"]],
  }),
  tool({
    id: "files.split-lines", name: "Split by Lines", summary: "Cut a text file into pieces of N lines (nameaa, nameab, …).", group: "files",
    in: [FILE, { name: "lines", kind: "number", value: 1000 }, { name: "prefix", hint: "default: the file name + ." }],
    run: (i) => { const f = i.file as Bytes, n = Math.max(1, i.lines ?? 1000), ls = str(f.data).match(/[^\n]*\n|[^\n]+$/g) ?? [], pre = String(i.prefix || `${f.name}.`), count = parts(Math.max(1, Math.ceil(ls.length / n))); return Array.from({ length: count }, (_, k) => file(pre + suffix(k), ls.slice(k * n, (k + 1) * n).join(""), "text/plain")); },
    tests: [[{ file: file("l.txt", "1\n2\n3\n4\n5\n"), lines: 2 }, (o) => outNames(o) === "l.txt.aa|l.txt.ab|l.txt.ac" && str((o as Bytes[])[2].data) === "5\n"], [{ file: file("w.txt", "a\r\nb\r\n"), lines: 1 }, (o) => (o as Bytes[]).map((b) => str(b.data)).join("|") === "a\r\n|b\r\n"]],
  }),
  tool({
    id: "files.concat", name: "Join Files", summary: "Join files end to end in the order picked (e.g. rejoin split pieces).", group: "files", in: [{ ...FOLDER, label: "Files (in order)" }, { name: "name", hint: "default: worked out from the pieces" }],
    run: (i) => {
      const fs = i.files as Bytes[], total = fs.reduce((n, f) => n + f.data.length, 0), out = new Uint8Array(total);
      fs.reduce((o, f) => (out.set(f.data, o), o + f.data.length), 0);
      const guess = fs[0]?.name.replace(/\.?(aa|001|part0*1)$/i, "") || "joined.bin";
      return file(String(i.name || (guess === fs[0]?.name ? `joined-${guess}` : guess)), out);
    },
    tests: [[{ files: pick(["v.bin.aa", "hel"], ["v.bin.ab", "lo"]) }, file("v.bin", "hello")], [{ files: pick(["a", "1"], ["b", "2"]), name: "ab.txt" }, file("ab.txt", "12")]],
  }),
  tool({
    id: "files.type", name: "File Type", summary: "What a file really is, from its contents (MIME type and description).", group: "files", in: [FILE],
    run: (i) => { const f = i.file as Bytes, t = sniff(f.data, f.name), dim = imageSize(f.data); return `${t.mime} — ${t.what}${dim ? `, ${dim[0]}×${dim[1]}` : ""}`; },
    tests: [[{ file: file("x.dat", Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 1, 0, 0, 0, 0, 64)) }, "image/png — PNG image, 256×64"], [{ file: file("doc", archiveSample()) }, "application/zip — Zip archive"], [{ file: file("a", '{"a":1}') }, "application/json — JSON data"]],
  }),
  tool({
    id: "files.stat", name: "File Info", summary: "Size, detected type, line count and SHA-256 of a file (the picker provides no owner, permissions or dates).", group: "files", in: [FILE],
    run: (i) => Object.entries(stat(i.file)).map(([k, v]) => `${k.padEnd(9)} ${v}`).join("\n"),
    tests: [[{ file: file("abc.txt", "abc") }, "name      abc.txt\nsize      3 bytes (3 B)\ntype      text/plain — Text\nlines     1\nsha256    ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"]],
  }),
  tool({
    id: "files.stat-json", name: "File Info (JSON)", summary: "The same file facts as JSON.", group: "files", in: [FILE],
    run: (i) => stat(i.file),
    tests: [[{ file: file("e", new Uint8Array(0)) }, { name: "e", size: "0 bytes (0 B)", type: "application/x-empty — Empty file", sha256: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855" }]],
  }),

  tool({
    id: "compare-two-documents-archives-or-database-schemas", name: "Compare Two Files", summary: "Line diff for documents, entry diff for archives, schema diff for SQLite databases, byte diff otherwise.", group: "files",
    in: [{ name: "a", kind: "file", label: "First" }, { name: "b", kind: "file", label: "Second" }],
    run: (i) => compare(i.a, i.b),
    tests: [[{ a: file("a.txt", "one\ntwo\nthree\n"), b: file("b.txt", "one\n2\nthree\nfour\n") }, "--- a.txt\n+++ b.txt\n@@ line 2 @@\n- two\n+ 2\n@@ line 4 @@\n+ four"], [{ a: file("a.bin", Uint8Array.of(1, 2, 3)), b: file("b.bin", Uint8Array.of(1, 9, 3, 4)) }, "The files differ: 3 B vs 4 B, first difference at byte 1, 2 bytes differ"]],
  }),
  tool({
    id: "preview-text-documents-archives-and-databases", name: "Preview File", summary: "A quick look inside: text lines, archive entries, SQLite tables, image size, or a hex dump.", group: "files", in: [FILE, { name: "lines", kind: "number", value: 40 }],
    run: (i) => preview((i.file as Bytes).data, (i.file as Bytes).name, i.lines ?? 40),
    tests: [[{ file: file("n.txt", "alpha\nbeta\ngamma"), lines: 2 }, "Text · text/plain · 16 B\n3 lines\n\nalpha\nbeta\n… 1 more lines"], [{ file: file("a.zip", archiveSample()) }, (o) => /^Zip archive .*\n3 entries\n/.test(String(o)) && /docs\/readme\.txt/.test(String(o))], [{ file: file("b.bin", Uint8Array.of(0, 1, 2, 65)) }, (o) => String(o) === `Binary data · application/octet-stream · 4 B\n\n00000000  ${"00 01 02 41".padEnd(47)}  ...A`]],
  }),
  tool({
    id: "evaluate-if-this-then-that-folder-rules", name: "Check Folder Rules", summary: "Which folder each file would go to under your rules (\"*.pdf -> Documents\", \"type:image -> Photos\", \"larger:10mb -> Big\").", group: "files",
    in: [{ ...FOLDER, label: "Files" }, { name: "rules", kind: "long", value: "*.pdf -> Documents\ntype:image -> Photos\nlarger:10mb -> Large\n* -> Other" }],
    run: (i) => plan(folder(i.files), parseRules(i.rules ?? "")),
    tests: [[{ files: pick(["Invoice.PDF", "%PDF-1.4"], ["cat.bin", Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0)], ["notes.txt", "hi"]), rules: "*.pdf -> Documents\ntype:image -> Photos\nname:/^notes/ and smaller:1kb -> Notes" }, [{ file: "Invoice.PDF", folder: "Documents", rule: "*.pdf -> Documents" }, { file: "cat.bin", folder: "Photos", rule: "type:image -> Photos" }, { file: "notes.txt", folder: "Notes", rule: "name:/^notes/ and smaller:1kb -> Notes" }]], [{ files: pick(["x.doc", "x"]), rules: "ext:pdf -> Docs" }, [{ file: "x.doc", folder: null, rule: null }]]],
  }),
  tool({
    id: "rule-based-file-organization", name: "Organize by Rules", summary: "Sort files into folders by your rules and get the result as one zip (files no rule matches go to Unsorted/).", group: "files",
    in: [{ ...FOLDER, label: "Files" }, { name: "rules", kind: "long", value: "ext:jpg,jpeg,png,heic -> Photos\next:pdf,docx,txt -> Documents\ntype:audio -> Music" }, { name: "name", label: "Zip name", value: "organized.zip" }],
    run: (i) => {
      const items = folder(i.files), byPath = new Map(items.map((e) => [e.path, e]));
      return file(String(i.name || "organized.zip"), writeZip(plan(items, parseRules(i.rules ?? "")).map((p) => ({ path: `${p.folder ?? "Unsorted"}/${p.file.split("/").pop()}`, data: byPath.get(p.file)!.read() }))), "application/zip");
    },
    tests: [[{ files: pick(["a.jpg", "1"], ["b.pdf", "2"], ["c.xyz", "3"]), rules: "ext:jpg -> Photos\next:pdf -> Documents" }, (o) => readZip((o as Bytes).data).map((e) => e.path).join() === "Photos/a.jpg,Documents/b.pdf,Unsorted/c.xyz"],
      [{ files: pick(["big.log", "x".repeat(3000)], ["small.log", "x"], ["inv-1.txt", "invoice 42"]), rules: "*.log and larger:2k -> Big logs\ncontains:invoice -> Money" }, (o) => readZip((o as Bytes).data).map((e) => e.path).join() === "Big logs/big.log,Unsorted/small.log,Money/inv-1.txt"]],
  }),
];

function stat(f: Bytes) {
  const t = sniff(f.data, f.name), dim = imageSize(f.data), text = t.mime.startsWith("text/") || /json|xml|yaml/.test(t.mime);
  return { name: f.name, size: `${f.data.length.toLocaleString("en-US")} bytes (${human(f.data.length)})`, type: `${t.mime} — ${t.what}`, ...(dim && { pixels: `${dim[0]}×${dim[1]}` }), ...(text && { lines: lines(str(f.data)).length }), sha256: hex(sha256(f.data)) };
}
