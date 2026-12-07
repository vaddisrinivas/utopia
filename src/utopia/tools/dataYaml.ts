// YAML 1.2 (core schema): block & flow collections, plain/quoted/block scalars, anchors, aliases, merge keys, tags,
// multiple documents. Plus a block-style serializer, a comment-keeping re-indenter and a yamllint-style linter.
import type { Json } from "./dataLib";

type Dup = (key: string, line: number, col: number) => void;

function resolveScalar(v: string): Json {
  if (/^(~|null|Null|NULL|)$/.test(v)) return null;
  if (/^(true|True|TRUE)$/.test(v)) return true;
  if (/^(false|False|FALSE)$/.test(v)) return false;
  if (/^[-+]?[0-9]+$/.test(v)) return parseInt(v, 10);
  if (/^0o[0-7]+$/.test(v)) return parseInt(v.slice(2), 8);
  if (/^0x[0-9a-fA-F]+$/.test(v)) return parseInt(v.slice(2), 16);
  if (/^[-+]?(\.[0-9]+|[0-9]+(\.[0-9]*)?)([eE][-+]?[0-9]+)?$/.test(v)) return parseFloat(v);
  if (/^[-+]?\.(inf|Inf|INF)$/.test(v)) return v[0] === "-" ? -Infinity : Infinity;
  if (/^\.(nan|NaN|NAN)$/.test(v)) return NaN;
  return v;
}

const ESC: Record<string, string> = { "0": "\0", a: "\x07", b: "\b", t: "\t", "\t": "\t", n: "\n", v: "\v", f: "\f", r: "\r", e: "\x1b", " ": " ", '"': '"', "/": "/", "\\": "\\", N: "\x85", _: "\xa0", L: "\u2028", P: "\u2029" };

/** Every document in a YAML stream. `dup` collects duplicate keys instead of failing. */
export function parseYamlAll(src: string, dup?: Dup): Json[] {
  const s = String(src ?? "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n"), len = s.length;
  const anchors = new Map<string, Json>();
  let p = 0, rawStr = false;
  const pos = (q = p) => { const before = s.slice(0, q).split("\n"); return [before.length, before[before.length - 1].length + 1]; };
  const fail = (m: string, q = p): never => { const [l, c] = pos(q); throw new Error(`YAML error at line ${l}, column ${c}: ${m}`); };
  const colOf = (q = p) => q - (s.lastIndexOf("\n", q - 1) + 1);
  const lineEnd = (q = p) => { const e = s.indexOf("\n", q); return e < 0 ? len : e; };
  const sep = (q: number) => q >= len || s[q] === " " || s[q] === "\t" || s[q] === "\n";
  const skipInline = () => { while (s[p] === " " || s[p] === "\t") p++; };
  const atBreak = () => p >= len || s[p] === "\n" || (s[p] === "#" && (p === 0 || /[ \t\n]/.test(s[p - 1])));
  const docMarker = (q = p) => colOf(q) === 0 && (s.startsWith("---", q) || s.startsWith("...", q)) && sep(q + 3);
  const skipToContent = () => {
    for (;;) {
      skipInline();
      if (s[p] === "#" && (p === 0 || /[ \t\n]/.test(s[p - 1]))) p = lineEnd();
      if (s[p] !== "\n") return;
      p++;
      let q = p;
      while (s[q] === " ") q++;
      if (s[q] === "\t") { let r = q; while (s[r] === " " || s[r] === "\t") r++; if (r < len && s[r] !== "\n" && s[r] !== "#") fail("tabs can't be used for indentation", q); }
    }
  };
  const nextIndent = () => (p >= len || docMarker() ? -1 : colOf());
  const word = () => { const st = p; while (p < len && !/[\s,\[\]{}]/.test(s[p])) p++; return s.slice(st, p); };
  const finish = (raw: string) => (rawStr ? raw : resolveScalar(raw));

  function isKeyLine(q: number) {
    for (const e = lineEnd(q); q < e; q++) {
      if (s[q] === "#" && /[ \t]/.test(s[q - 1])) return false;
      if (s[q] === ":" && sep(q + 1)) return true;
    }
    return false;
  }

  function quoted(): string {
    const qc = s[p++];
    let out = "";
    for (;;) {
      if (p >= len) fail("unclosed quoted string");
      const c = s[p];
      if (c === qc) { if (qc === "'" && s[p + 1] === "'") { out += "'"; p += 2; continue; } p++; return out; }
      if (c === "\\" && qc === '"') {
        const e = s[p + 1];
        if (e === "\n") { p += 2; while (s[p] === " " || s[p] === "\t") p++; continue; }
        const hexLen = e === "x" ? 2 : e === "u" ? 4 : e === "U" ? 8 : 0;
        if (hexLen) { const h = s.slice(p + 2, p + 2 + hexLen); if (!/^[0-9a-fA-F]+$/.test(h) || h.length !== hexLen) fail("bad escape"); out += String.fromCodePoint(parseInt(h, 16)); p += 2 + hexLen; continue; }
        if (!(e in ESC)) fail(`unknown escape \\${e}`);
        out += ESC[e]; p += 2; continue;
      }
      if (c === "\n") { // line folding
        out = out.replace(/[ \t]+$/, "");
        let empty = 0;
        p++;
        for (;;) { while (s[p] === " " || s[p] === "\t") p++; if (s[p] === "\n") { empty++; p++; } else break; }
        if (docMarker()) fail("document marker inside a quoted string");
        out += empty ? "\n".repeat(empty) : " ";
        continue;
      }
      out += c; p++;
    }
  }

  function plain(parent: number, flow: boolean): Json {
    const stop = (q: number) => q >= len || s[q] === "\n" || (s[q] === "#" && /[ \t]/.test(s[q - 1])) || (s[q] === ":" && (sep(q + 1) || (flow && /[,\]}]/.test(s[q + 1])))) || (flow && /[,\[\]{}]/.test(s[q]));
    let out = "", end = p;
    for (;;) {
      const st = p;
      while (!stop(p)) p++;
      out += s.slice(st, p).replace(/[ \t]+$/, "");
      end = p;
      if (s[p] !== "\n") break;
      // continuation lines: more indented than the parent, not a comment or document marker
      let q = p, empty = 0;
      for (;;) { q++; let r = q; while (s[r] === " " || s[r] === "\t") r++; if (s[r] === "\n") { empty++; q = r; continue; } q = r; break; }
      if (q >= len || s[q] === "#" || docMarker(q) || (!flow && colOf(q) <= parent) || (flow && /[,\]}]/.test(s[q])) || (!flow && isKeyLine(q))) break;
      out += empty ? "\n".repeat(empty) : " ";
      p = q;
    }
    p = end;
    return finish(out);
  }

  function blockScalar(parent: number): string {
    const literal = s[p++] === "|";
    let chomp = "", explicit = 0;
    for (let k = 0; k < 2; k++) { if (s[p] === "+" || s[p] === "-") chomp = s[p++]; else if (/[1-9]/.test(s[p] ?? "")) explicit = +s[p++]; }
    skipInline();
    if (s[p] === "#") p = lineEnd();
    if (p < len && s[p] !== "\n") fail("bad block scalar header");
    p++;
    let ind = explicit ? Math.max(parent, 0) + explicit : -1;
    const out: string[] = [];
    while (p < len) {
      const e = lineEnd(), line = s.slice(p, e), lead = line.length - line.trimStart().length;
      if (line.trim() === "") { out.push(ind >= 0 ? line.slice(ind) : ""); p = Math.min(len, e + 1); continue; }
      if (ind < 0) ind = lead > parent ? lead : Infinity;
      if (lead < ind || docMarker()) break;
      out.push(line.slice(ind));
      p = Math.min(len, e + 1);
    }
    let last = out.length;
    while (last && out[last - 1] === "") last--;
    const body = out.slice(0, last), trailing = out.length - last;
    let text: string;
    if (literal) text = body.join("\n");
    else {
      text = "";
      let prevNormal = false, empty = 0, first = true;
      for (const l of body) {
        if (l === "") { empty++; continue; }
        const more = /^[ \t]/.test(l);
        text += first ? "\n".repeat(empty) : prevNormal && !more ? (empty ? "\n".repeat(empty) : " ") : "\n".repeat(empty + 1);
        text += l; prevNormal = !more; empty = 0; first = false;
      }
    }
    if (!body.length) return chomp === "+" ? "\n".repeat(trailing) : "";
    return chomp === "-" ? text : chomp === "+" ? text + "\n" + "\n".repeat(trailing) : text + "\n";
  }

  function flowNode(): Json {
    let anchor: string | undefined, tag: string | undefined;
    for (;;) { flowSkip(); if (s[p] === "&") { p++; anchor = word(); } else if (s[p] === "!") tag = word(); else break; }
    rawStr = tag === "!!str" || tag === "!";
    let v: Json;
    if (s[p] === "[" || s[p] === "{") v = flow();
    else if (s[p] === '"' || s[p] === "'") v = quoted();
    else if (s[p] === "*") { p++; const n = word(); if (!anchors.has(n)) fail(`unknown alias *${n}`); v = anchors.get(n)!; }
    else v = plain(-1, true);
    rawStr = false;
    v = applyTag(v, tag);
    if (anchor) anchors.set(anchor, v);
    return v;
  }
  function flowSkip() { for (;;) { while (s[p] === " " || s[p] === "\t" || s[p] === "\n") p++; if (s[p] === "#") p = lineEnd(); else return; } }
  function flow(): Json {
    const open = s[p++], close = open === "[" ? "]" : "}", arr: Json[] = [], obj: Record<string, Json> = {};
    for (;;) {
      flowSkip();
      if (p >= len) fail(`unclosed ${open}`);
      if (s[p] === close) { p++; break; }
      const kp = p;
      if (s[p] === "?" && sep(p + 1)) p++;
      const k = s[p] === ":" ? null : flowNode();
      flowSkip();
      let v: Json = null, pair = false;
      if (s[p] === ":") { pair = true; p++; flowSkip(); if (s[p] !== "," && s[p] !== close) v = flowNode(); flowSkip(); }
      if (open === "[") arr.push(pair ? { [keyStr(k)]: v } : k);
      else { const key = keyStr(k); if (key in obj) dupe(key, kp); obj[key] = v; }
      if (s[p] === ",") { p++; continue; }
      if (s[p] === close) { p++; break; }
      fail(`expected , or ${close}`);
    }
    return open === "[" ? arr : obj;
  }
  const keyStr = (k: Json) => (k !== null && typeof k === "object" ? JSON.stringify(k) : String(k));
  const dupe = (k: string, q: number) => { if (dup) { const [l, c] = pos(q); dup(k, l, c); } else fail(`duplicate key "${k}"`, q); };

  function applyTag(v: Json, tag?: string): Json {
    if (!tag) return v;
    if (tag === "!!int") return parseInt(String(v), /^0x/i.test(String(v)) ? 16 : 10);
    if (tag === "!!float") return parseFloat(String(v));
    if (tag === "!!bool") return /^(true|yes|on)$/i.test(String(v));
    if (tag === "!!null") return null;
    if (tag === "!!str") return v === null ? "" : typeof v === "object" ? v : String(v);
    return v;
  }

  /** A node after "key:", "- " or at document start. `mode` says what may follow on the same line. */
  function node(parent: number, mode: "map" | "seq" | "doc"): Json {
    let anchor: string | undefined, tag: string | undefined, sameLine = true, v: Json;
    for (;;) {
      skipInline();
      if (s[p] === "&" && !atBreak()) { p++; anchor = word(); continue; }
      if (s[p] === "!" && !atBreak()) { tag = word(); continue; }
      if (atBreak()) {
        skipToContent();
        const c = nextIndent();
        if (c > parent && sameLine) { sameLine = false; continue; }
        if (mode === "map" && c === parent && c >= 0 && s[p] === "-" && sep(p + 1)) { v = seq(c); break; }
        v = null;
        break;
      }
      v = inline(parent, mode === "map" && sameLine, tag);
      break;
    }
    v = applyTag(v, tag);
    if (anchor) anchors.set(anchor, v);
    return v;
  }

  function inline(parent: number, noCompact: boolean, tag?: string): Json {
    const c = colOf(), ch = s[p];
    if (ch === "*") { p++; const n = word(); if (!anchors.has(n)) fail(`unknown alias *${n}`); return anchors.get(n)!; }
    if (ch === "|" || ch === ">") return blockScalar(parent);
    if (ch === "-" && sep(p + 1)) { if (noCompact) fail("a sequence can't start on the same line as its key"); return seq(c); }
    if (ch === "?" && sep(p + 1)) fail("complex keys (?) are not supported");
    const st = p, keyAhead = () => { skipInline(); return s[p] === ":" && sep(p + 1); };
    let v: Json;
    rawStr = tag === "!!str" || tag === "!";
    if (ch === "[" || ch === "{") v = flow();
    else if (ch === '"' || ch === "'") v = quoted();
    else if (isKeyLine(p)) { rawStr = false; if (noCompact) fail("mapping values are not allowed here"); return map(c); }
    else v = plain(parent, false);
    rawStr = false;
    if ((ch === '"' || ch === "'" || ch === "[" || ch === "{") && keyAhead()) { if (noCompact) fail("mapping values are not allowed here"); p = st; return map(c); }
    skipInline();
    if (!atBreak()) fail("unexpected text after value");
    return v;
  }

  function seq(c: number): Json[] {
    const a: Json[] = [];
    for (;;) {
      p++;
      a.push(node(c, "seq"));
      skipToContent();
      const n = nextIndent();
      if (n === c && s[p] === "-" && sep(p + 1)) continue;
      if (n > c) fail("bad indentation of a sequence entry");
      return a;
    }
  }

  function map(c: number): Record<string, Json> {
    const o: Record<string, Json> = {}, explicit = new Set<string>();
    for (;;) {
      const kp = p;
      let k = "", isMerge = false;
      if (s[p] === '"' || s[p] === "'") k = quoted();
      else if (s[p] === "*") { p++; k = keyStr(anchors.get(word()) ?? fail("unknown alias")); }
      else if (s[p] === "?" && sep(p + 1)) fail("complex keys (?) are not supported");
      else if (s[p] === "-" && sep(p + 1)) fail("unexpected sequence entry inside a mapping");
      else { const st = p; while (!(s[p] === ":" && sep(p + 1)) && p < lineEnd()) p++; const raw = s.slice(st, p).trim(); isMerge = raw === "<<"; k = keyStr(resolveScalar(raw)); }
      skipInline();
      if (s[p] !== ":" || !sep(p + 1)) fail("expected ':' after a key");
      p++;
      const v = node(c, "map");
      if (isMerge) for (const src of Array.isArray(v) ? v : [v]) { // earlier sources and explicit keys win
        if (!src || typeof src !== "object" || Array.isArray(src)) fail("merge key (<<) needs a mapping or a list of mappings", kp);
        for (const [mk, mv] of Object.entries(src as Record<string, Json>)) if (!(mk in o)) o[mk] = mv;
      }
      else { if (explicit.has(k)) dupe(k, kp); explicit.add(k); o[k] = v; }
      skipToContent();
      const n = nextIndent();
      if (n === c) continue;
      if (n > c) fail("bad indentation of a mapping entry");
      break;
    }
    return o;
  }

  const docs: Json[] = [];
  for (;;) {
    skipToContent();
    while (s[p] === "%" && colOf() === 0) { p = lineEnd(); skipToContent(); }
    if (p >= len) break;
    if (docMarker() && s.startsWith("...", p)) { p += 3; continue; }
    if (docMarker()) p += 3;
    docs.push(node(-1, "doc"));
    skipToContent();
    if (p < len && !docMarker()) fail("unexpected content (check the indentation)");
  }
  return docs;
}

const PLAIN_RISKY = /^(yes|no|on|off)$/i; // YAML 1.1 booleans: quote them for older parsers
function yamlPlainOk(s: string) {
  return s !== "" && s === s.trim() && !/^[-?:,\[\]{}#&*!|>'"%@`]/.test(s) && !/:(\s|$)|\s#|[\x00-\x1f\x7f\x85\u2028\u2029]/.test(s) && resolveScalar(s) === s && !PLAIN_RISKY.test(s);
}

/** Block-style YAML. */
export function toYaml(v: unknown, ind = 2): string {
  const pad = (n: number) => " ".repeat(n);
  const isBlock = (x: unknown) => !!x && typeof x === "object" && Object.keys(x).length > 0;
  const scalar = (x: unknown, d: number): string => {
    if (x === null || x === undefined) return "null";
    if (typeof x === "number") return Number.isNaN(x) ? ".nan" : x === Infinity ? ".inf" : x === -Infinity ? "-.inf" : String(x);
    if (typeof x === "boolean") return String(x);
    if (Array.isArray(x)) return "[]";
    if (typeof x === "object") return "{}";
    const s = String(x);
    if (s.includes("\n") && !/[\r\x00-\x08\x0b-\x1f]/.test(s) && !/^[ \t]/.test(s) && !/[ \t]\n/.test(s)) {
      const ind2 = s.endsWith("\n") ? (s.endsWith("\n\n") ? "|+" : "|") : "|-";
      const body = s.endsWith("\n") ? s.slice(0, -1) : s;
      return ind2 + "\n" + body.split("\n").map((l) => (l ? pad(d) + l : "")).join("\n");
    }
    return yamlPlainOk(s) ? s : JSON.stringify(s);
  };
  const key = (k: string) => (yamlPlainOk(k) ? k : JSON.stringify(k));
  const block = (x: unknown, d: number): string[] => {
    if (Array.isArray(x)) return x.flatMap((it) => {
      if (!isBlock(it)) return [`${pad(d)}- ${scalar(it, d + 2)}`];
      const sub = block(it, d + 2);
      sub[0] = `${pad(d)}- ${sub[0].slice(d + 2)}`;
      return sub;
    });
    return Object.entries(x as Record<string, unknown>).filter(([, v]) => v !== undefined).flatMap(([k, v]) => (isBlock(v) ? [`${pad(d)}${key(k)}:`, ...block(v, d + ind)] : [`${pad(d)}${key(k)}: ${scalar(v, d + ind)}`]));
  };
  return (isBlock(v) ? block(v, 0).join("\n") : scalar(v, ind)) + "\n";
}

const BLOCK_HEADER = /(^|[:\-]\s+)(&\S+\s+)?(![^\s]*\s+)?[|>][-+1-9]*\s*(#.*)?$/;

/** Re-indent a YAML document to `ind` spaces per level, keeping comments and block scalars. */
export function formatYaml(src: string, ind = 2): string {
  const text = String(src ?? "").replace(/\r\n?/g, "\n");
  const before = parseYamlAll(text);
  const stack: { o: number; n: number }[] = [{ o: 0, n: 0 }], out: string[] = [];
  let blk: { o: number; n: number; first: number } | null = null;
  const level = (o: number) => { while (stack.length > 1 && stack[stack.length - 1].o > o) stack.pop(); const t = stack[stack.length - 1]; if (o > t.o) { stack.push({ o, n: t.n + ind }); return t.n + ind; } return t.n; };
  for (const raw of text.split("\n")) {
    const line = raw.replace(/[ \t]+$/, ""), lead = line.length - line.trimStart().length, body = line.trimStart();
    if (blk) {
      if (!body) { out.push(""); continue; }
      if (lead > blk.o) { if (blk.first < 0) blk.first = lead; out.push(" ".repeat(blk.n + Math.max(0, lead - blk.first)) + body); continue; }
      blk = null;
    }
    if (!body) { out.push(""); continue; }
    if (body.startsWith("#")) { const t = stack.filter((x) => x.o <= lead).pop()!; out.push(" ".repeat(t.n) + body); continue; }
    if (/^(---|\.\.\.)(\s|$)/.test(line) || body.startsWith("%")) { stack.length = 1; out.push(body); continue; }
    const n = level(lead);
    let rest = body, prefix = "", o = lead, nn = n;
    for (let m; (m = /^-( +|$)/.exec(rest)); ) { // "- " entries open a level at their content column
      o += m[0].length; rest = rest.slice(m[0].length); prefix += m[1] ? "- " : "-"; nn += 2;
      if (rest) { while (stack.length > 1 && stack[stack.length - 1].o >= o) stack.pop(); stack.push({ o, n: nn }); }
    }
    rest = rest.replace(/^((?:"[^"]*"|'[^']*'|[^\s#'"{\[][^#]*?)):[ \t]{2,}(?=\S)/, "$1: ");
    out.push(" ".repeat(n) + prefix + rest);
    if (BLOCK_HEADER.test(rest)) blk = { o: lead, n: nn + ind, first: -1 };
  }
  while (out.length && out[out.length - 1] === "") out.pop();
  const res = out.join("\n") + "\n";
  if (JSON.stringify(parseYamlAll(res)) !== JSON.stringify(before)) throw new Error("This YAML uses a layout the formatter can't re-indent safely");
  return res;
}

/** yamllint-style problems: "line:col  level  message  (rule)". */
export function lintYaml(src: string, relaxed = false): string {
  const text = String(src ?? ""), probs: [number, number, "error" | "warning", string, string][] = [];
  const add = (l: number, c: number, lvl: "error" | "warning", m: string, rule: string) => probs.push([l, c, relaxed && rule !== "syntax" && rule !== "key-duplicates" ? "warning" : lvl, m, rule]);
  try { parseYamlAll(text, (k, l, c) => add(l, c, "error", `duplication of key "${k}" in mapping`, "key-duplicates")); }
  catch (e) { const m = /line (\d+), column (\d+): (.*)/.exec((e as Error).message); add(m ? +m[1] : 1, m ? +m[2] : 1, "error", `syntax error: ${m ? m[3] : (e as Error).message}`, "syntax"); }
  const ls = text.replace(/\r\n?/g, "\n").split("\n"), max = relaxed ? 120 : 80;
  if (!relaxed && !/^\s*(#.*\n|%.*\n|\s*\n)*---/.test(text) && text.trim()) add(1, 1, "warning", 'missing document start "---"', "document-start");
  let blank = 0, unit = 0, inBlock = -1;
  const levels = [0];
  ls.forEach((line, i) => {
    const n = i + 1, lead = line.length - line.trimStart().length, body = line.trim();
    if (i === ls.length - 1 && line === "") return;
    if (inBlock >= 0) { if (!body || lead > inBlock) { if (/[ \t]+$/.test(line) && body) add(n, line.trimEnd().length + 1, "error", "trailing spaces", "trailing-spaces"); return; } inBlock = -1; }
    if (/[ \t]+$/.test(line)) add(n, line.trimEnd().length + 1, "error", "trailing spaces", "trailing-spaces");
    if ([...line].length > max && !/^\s*\S+$/.test(line)) add(n, max + 1, relaxed ? "warning" : "error", `line too long (${[...line].length} > ${max} characters)`, "line-length");
    if (!body) { blank++; if (blank === 3) add(n, 1, "error", "too many blank lines (3 > 2)", "empty-lines"); return; }
    blank = 0;
    if (/^\t/.test(line.slice(0, lead + 1)) || /^ *\t/.test(line)) add(n, 1, "error", "found character '\\t' that cannot start any token", "indentation");
    const code = stripComment(line);
    if (!body.startsWith("#")) {
      while (levels.length > 1 && levels[levels.length - 1] > lead) levels.pop();
      const top = levels[levels.length - 1];
      if (lead > top) { if (!unit) unit = lead - top; else if (lead - top !== unit) add(n, lead + 1, "error", `wrong indentation: expected ${top + unit} but found ${lead}`, "indentation"); levels.push(lead); }
      const d = /^\s*((?:- +)+)\S/.exec(code);
      if (d) levels.push(lead + d[1].length);
    }
    const cm = line.slice(code.length);
    if (cm) {
      if (!/^#(\s|!|$)/.test(cm.trimStart()) && !relaxed) add(n, code.length + 2, "warning", "missing starting space in comment", "comments");
      if (code.trim() && !/\s{2,}$/.test(code) && !relaxed) add(n, code.length + 1, "warning", "too few spaces before comment", "comments");
    }
    const hy = /^(\s*)-( {2,})\S/.exec(code);
    if (hy) add(n, hy[1].length + 2, "error", "too many spaces after hyphen", "hyphens");
    const kv = /^(\s*(?:- +)*)((?:"[^"]*"|'[^']*'|[^\s#'"{\[,][^#]*?))(\s*):( *)(\S?)/.exec(code);
    if (kv && /\S/.test(kv[2])) {
      if (kv[3] && !/^(<<|\?)$/.test(kv[2])) add(n, kv[1].length + kv[2].length + 1, "error", "too many spaces before colon", "colons");
      if (kv[4].length > 1 && kv[5] && kv[5] !== "#") add(n, kv[1].length + kv[2].length + kv[3].length + 3, "error", "too many spaces after colon", "colons");
    }
    const val = /^(?:\s*(?:- +)*(?:[^\s#'"][^#]*?|"[^"]*"|'[^']*')\s*:\s+|\s*- +)(.+?)\s*$/.exec(code);
    if (val && !relaxed && /^(yes|no|on|off|y|n|Yes|No|YES|NO|On|Off|ON|OFF|True|TRUE|False|FALSE)$/.test(val[1])) add(n, code.lastIndexOf(val[1]) + 1, "warning", "truthy value should be one of [false, true]", "truthy");
    for (const [re, what] of [[/\{( +)[^}]|[^{]( +)\}/, "braces"], [/\[( +)[^\]]|[^\[]( +)\]/, "brackets"]] as const) if (re.test(code.replace(/"[^"]*"|'[^']*'/g, '""'))) add(n, 1, "error", `too many spaces inside ${what}`, what);
    if (/,\S/.test(code.replace(/"[^"]*"|'[^']*'/g, '""')) && /[\[{]/.test(code)) add(n, 1, "error", "too few spaces after comma", "commas");
    if (BLOCK_HEADER.test(code.trimEnd())) inBlock = lead;
  });
  if (text && !text.endsWith("\n")) add(ls.length, ls[ls.length - 1].length + 1, "error", "no new line character at the end of file", "new-line-at-end-of-file");
  else if (/\n\n$/.test(text)) add(ls.length - 1, 1, "error", "too many blank lines at end of file", "empty-lines");
  probs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return probs.length ? probs.map(([l, c, lvl, m, r]) => `${l}:${c}  ${lvl}  ${m}  (${r})`).join("\n") : "No problems found.";
}

/** Code part of a line, without a trailing comment (quote-aware). */
function stripComment(line: string) {
  let q = "";
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === q) q = ""; continue; }
    if ((c === '"' || c === "'") && (i === 0 || /[\s:\[{,\-]/.test(line[i - 1]))) q = c;
    else if (c === "#" && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i);
  }
  return line;
}
