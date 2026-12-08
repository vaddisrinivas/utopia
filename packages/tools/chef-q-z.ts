import { b64, file, hex, lines, str, tool, unb64, unhex, utf8, type Field, type Group, type Inputs, type Out, type Tool } from "./kit";

// Shared helpers for the chef-q-z tool files, then the text/regex/format tools.

/** Missing inputs take their field defaults, so a tool runs the same from a test or from its form. */
export const T = (t: Tool): Tool =>
  tool({ ...t, run: (i) => { const o: Inputs = { ...i }; for (const f of t.in) if (o[f.name] === undefined && f.value !== undefined) o[f.name] = f.value; return t.run(o); } });
/** A one-text-input tool. */
export const S = (id: string, name: string, summary: string, group: Group, run: (s: string, i: Inputs) => Out, tests: [string | Inputs, Out | ((o: Out) => boolean)][], extra: Field[] = []): Tool =>
  T({ id, name, summary, group, in: [{ name: "text", kind: "long" }, ...extra], run: (i) => run(String(i.text ?? ""), i), tests: tests.map(([a, b]) => [typeof a === "string" ? { text: a } : a, b]) });

export const latin1 = (b: Uint8Array) => { let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return s; };
export const unlatin1 = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 255);
export const FORMATS = ["UTF-8", "Hex", "Base64", "Latin-1"];
export const bytesOf = (s: unknown, f = "UTF-8") => { const t = String(s ?? ""); return f === "Hex" ? unhex(t) : f === "Base64" ? unb64(t) : f === "Latin-1" ? unlatin1(t) : utf8(t); };
export const textOf = (b: Uint8Array, f = "Hex") => (f === "Hex" ? hex(b) : f === "Base64" ? b64(b) : f === "Latin-1" ? latin1(b) : str(b));
/** A data input: a text box plus how to read it. */
export const binIn = (name = "input", value = "UTF-8", label?: string): Field[] => [{ name, kind: "long", label }, { name: `${name}Format`, kind: "choice", options: FORMATS, value, label: `${label ?? name} format` }];
export const keyIn = (name = "key", value = "UTF-8"): Field[] => [{ name }, { name: `${name}Format`, kind: "choice", options: FORMATS, value, label: `${name} format` }];
export const outIn = (value = "Hex"): Field => ({ name: "outputFormat", kind: "choice", options: [...FORMATS, "File"], value, label: "Output as" });
export const read = (i: Inputs, name = "input") => bytesOf(i[name], i[`${name}Format`]);
export const emit = (b: Uint8Array, i: Inputs, name = "output.bin"): Out => (i.outputFormat === "File" ? file(name, b) : textOf(b, i.outputFormat));
export const concat = (...a: Uint8Array[]) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) (o.set(x, p), (p += x.length)); return o; };
export const unescapeText = (s: string) =>
  s.replace(/\\(?:x([0-9a-fA-F]{2})|u\{([0-9a-fA-F]+)\}|u([0-9a-fA-F]{4})|([0-7]{1,3})|([\s\S]))/g, (_, x, cp, u, o, c) =>
    x ? String.fromCharCode(parseInt(x, 16)) : cp ? String.fromCodePoint(parseInt(cp, 16)) : u ? String.fromCharCode(parseInt(u, 16)) : o ? String.fromCharCode(parseInt(o, 8)) : ({ n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", v: "\v" } as Record<string, string>)[c] ?? c);
export const DELIMS: Record<string, string> = { Space: " ", Comma: ",", "Semi-colon": ";", Colon: ":", "Line feed": "\n", CRLF: "\r\n", None: "", "Forward slash": "/", Backslash: "\\" };
export const delimIn = (value = "Space", name = "delimiter"): Field => ({ name, kind: "choice", options: Object.keys(DELIMS), value });
const errOf = (f: () => Out): Out => { try { return f(); } catch (e) { return `Error: ${(e as Error).message}`; } };
const words = (s: string) => s.match(/[A-Z]{2,}(?=[A-Z][a-z]|\b|\d)|[A-Z]?[a-z]+|[A-Z]+|\d+/g) ?? [];
const cps = (s: string) => Array.from(s, (c) => c.codePointAt(0)!);
const conv = (id: string, name: string, enc: (s: string) => string, dec: (s: string) => string, tests: [Inputs, string][]) =>
  T({ id, name, summary: `Convert text to ${name.split("⇄ ")[1]} and back.`, group: "encode", in: [{ name: "text", kind: "long" }, { name: "mode", kind: "choice", options: ["Encode", "Decode"], value: "Encode" }], run: (i) => (i.mode === "Decode" ? dec : enc)(String(i.text ?? "")), tests });
const bytesTo = (s: string, base: number, pad: number) => Array.from(utf8(s), (b) => b.toString(base).padStart(pad, "0")).join(" ");
const bytesFrom = (s: string, base: number) => str(Uint8Array.from(s.trim().split(/[\s,]+/).filter(Boolean), (x) => parseInt(x, base)));

// Regex catalogue shared by Regex Patterns and Regular Expression.
const PATTERNS: Record<string, string> = {
  "Email address": "[\\w.+-]+@[A-Za-z\\d-]+(?:\\.[A-Za-z\\d-]+)*\\.[A-Za-z]{2,}",
  URL: "https?://[^\\s/$.?#][^\\s]*",
  "IPv4 address": "\\b(?:(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)\\.){3}(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)\\b",
  "IPv6 address": "(?:[0-9A-Fa-f]{1,4}:){7}[0-9A-Fa-f]{1,4}|(?:[0-9A-Fa-f]{1,4}:){1,7}:|(?:[0-9A-Fa-f]{1,4}:){1,6}:[0-9A-Fa-f]{1,4}|::(?:[0-9A-Fa-f]{1,4}:){0,5}[0-9A-Fa-f]{1,4}",
  "MAC address": "\\b[0-9A-Fa-f]{2}(?:[:-][0-9A-Fa-f]{2}){5}\\b",
  "Domain name": "\\b(?:[A-Za-z\\d](?:[A-Za-z\\d-]{0,61}[A-Za-z\\d])?\\.)+[A-Za-z]{2,}\\b",
  "Date (yyyy-mm-dd)": "\\b\\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\\d|3[01])\\b",
  "Time (hh:mm[:ss])": "\\b(?:[01]\\d|2[0-3]):[0-5]\\d(?::[0-5]\\d)?\\b",
  "Phone number": "\\+?\\d{1,3}?[ .-]?\\(?\\d{2,4}\\)?[ .-]?\\d{3,4}[ .-]?\\d{3,4}",
  "Hex colour": "#(?:[0-9A-Fa-f]{3,4}){1,2}\\b",
  "Credit card number": "\\b(?:\\d[ -]?){12,18}\\d\\b",
  UUID: "\\b[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}\\b",
  "US ZIP code": "\\b\\d{5}(?:-\\d{4})?\\b",
  "Integer or decimal": "-?\\d+(?:\\.\\d+)?",
  "Hex string": "\\b(?:0x)?[0-9A-Fa-f]{2,}\\b",
  "Strong password": "^(?=.*[a-z])(?=.*[A-Z])(?=.*\\d)(?=.*[^\\w\\s]).{8,}$",
  Username: "^[a-zA-Z0-9_-]{3,16}$",
  "HTML tag": "<\\/?[A-Za-z][^>]*>",
  Hashtag: "#[\\p{L}\\d_]+",
  "Slug": "^[a-z0-9]+(?:-[a-z0-9]+)*$",
};
const run = (pattern: string, flags: string, text: string) => [...text.matchAll(new RegExp(pattern, flags.includes("g") ? flags : flags + "g"))];

const MEMO = `Characters
.  any character except newline        \\d digit   \\D not digit
\\w word char [A-Za-z0-9_]   \\W not word   \\s whitespace   \\S not whitespace
\\t tab   \\n newline   \\r return   \\uFFFF unicode   \\xFF hex   \\ escape a special char
Sets
[abc] a, b or c   [^abc] not a, b or c   [a-z] range   [\\s\\S] anything
Anchors
^ start (of line with m)   $ end (of line with m)   \\b word boundary   \\B not boundary
Quantifiers
* 0 or more   + 1 or more   ? 0 or 1   {3} exactly 3   {3,} 3 or more   {3,5} 3 to 5   add ? to make lazy: *? +? {3,5}?
Groups
(abc) capture   (?<name>abc) named capture   (?:abc) non-capturing   \\1 back-reference   \\k<name> named back-reference
a|b alternation
Lookaround
(?=abc) followed by   (?!abc) not followed by   (?<=abc) preceded by   (?<!abc) not preceded by
Flags
g global   i ignore case   m multiline   s dot matches newline   u unicode   y sticky
Replacement
$1 group 1   $<name> named group   $& whole match   $\` before match   $' after match   $$ literal $`;

const STOP = new Set(
  "a about above after again against all am an and any are as at be because been before being below between both but by can could did do does doing down during each few for from further had has have having he her here hers herself him himself his how i if in into is it its itself just me more most my myself no nor not now of off on once only or other our ours ourselves out over own same she should so some such than that the their theirs them themselves then there these they this those through to too under until up very was we were what when where which while who whom why will with would you your yours yourself yourselves".split(" "),
);

const MORSE: Record<string, string> = {
  A: ".-", B: "-...", C: "-.-.", D: "-..", E: ".", F: "..-.", G: "--.", H: "....", I: "..", J: ".---", K: "-.-", L: ".-..", M: "--", N: "-.", O: "---", P: ".--.", Q: "--.-", R: ".-.", S: "...", T: "-", U: "..-", V: "...-", W: ".--", X: "-..-", Y: "-.--", Z: "--..",
  0: "-----", 1: ".----", 2: "..---", 3: "...--", 4: "....-", 5: ".....", 6: "-....", 7: "--...", 8: "---..", 9: "----.",
  ".": ".-.-.-", ",": "--..--", "?": "..--..", "'": ".----.", "!": "-.-.--", "/": "-..-.", "(": "-.--.", ")": "-.--.-", "&": ".-...", ":": "---...", ";": "-.-.-.", "=": "-...-", "+": ".-.-.", "-": "-....-", _: "..--.-", '"': ".-..-.", $: "...-..-", "@": ".--.-.",
};
const NATO = "Alfa Bravo Charlie Delta Echo Foxtrot Golf Hotel India Juliett Kilo Lima Mike November Oscar Papa Quebec Romeo Sierra Tango Uniform Victor Whiskey X-ray Yankee Zulu".split(" ");
const DIGITS = "Zero One Two Three Four Five Six Seven Eight Nine".split(" ");
const BRAILLE = " A1B'K2L@CIF/MSP\"E3H9O6R^DJG>NTQ,*5<-U8V.%[$+X!&;:4\\0Z7(_?W]#Y)=";

// SQL: one tokenizer for the formatter and the minifier.
const SQL_TOKEN = /(--[^\n]*|\/\*[\s\S]*?\*\/)|('(?:[^']|'')*'|"(?:[^"]|"")*"|`[^`]*`|\[[^\]]*\])|(\s+)|(\d+(?:\.\d+)?(?:e[+-]?\d+)?\b)|([A-Za-z_@#][\w$#@.]*)|(<>|!=|<=|>=|\|\||::|[(),;.*=<>+\-/%])|(.)/gy;
type Tok = { t: "comment" | "string" | "ws" | "num" | "word" | "op"; v: string };
const sqlTokens = (s: string): Tok[] => {
  const out: Tok[] = [];
  SQL_TOKEN.lastIndex = 0;
  for (let m; (m = SQL_TOKEN.exec(s)); ) out.push({ t: m[1] ? "comment" : m[2] ? "string" : m[3] ? "ws" : m[4] ? "num" : m[5] ? "word" : "op", v: m[0] });
  return out;
};
const SQL_KW = new Set("select from where and or not in is null like between exists as on join inner left right full outer cross natural group by order having limit offset union all distinct insert into values update set delete create table alter drop index view primary key foreign references default case when then else end asc desc with returning top fetch next rows only count sum avg min max cast coalesce if replace truncate except intersect over partition".split(" "));
const CLAUSES = ["select", "from", "where", "group by", "order by", "having", "limit", "offset", "union all", "union", "except", "intersect", "values", "set", "insert into", "update", "delete from", "returning", "with", "left outer join", "right outer join", "full outer join", "left join", "right join", "inner join", "full join", "cross join", "join", "on"];

export function sqlFormat(sql: string, indent = "  ", upper = true): string {
  const toks = sqlTokens(sql).filter((t) => t.t !== "ws");
  const kw = (v: string) => (upper ? v.toUpperCase() : v.toLowerCase());
  let out = "", depth = 0, line = true;
  const nl = (d = depth) => { out = out.replace(/\s+$/, "") + "\n" + indent.repeat(Math.max(d, 0)); line = true; };
  const put = (v: string) => { if (!line && !/[\s(]$/.test(out) && !/^[,);.]/.test(v) && !out.endsWith(".")) out += " "; out += v; line = false; };
  const stack: boolean[] = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i], low = t.v.toLowerCase();
    if (t.t === "word") {
      const clause = CLAUSES.find((c) => c.split(" ").every((w, k) => toks[i + k]?.v.toLowerCase() === w));
      if (clause) {
        const n = clause.split(" ").length;
        if (out) nl(depth - (clause === "on" ? -1 : 0));
        put(toks.slice(i, i + n).map((x) => kw(x.v)).join(" "));
        i += n - 1;
        if (["select", "where", "group by", "order by", "having", "set", "values"].includes(clause)) nl(depth + 1);
        continue;
      }
      if ((low === "and" || low === "or") && stack.at(-1) !== false) { nl(depth + 1); put(kw(t.v)); continue; }
      put(SQL_KW.has(low) ? kw(t.v) : t.v);
    } else if (t.v === "(") {
      const sub = toks[i + 1]?.v.toLowerCase() === "select";
      put("(");
      stack.push(sub);
      if (sub) (depth++, nl());
    } else if (t.v === ")") {
      if (stack.pop()) (depth--, nl());
      out += ")";
      line = false;
    } else if (t.v === ",") {
      out += ",";
      if (!stack.length || stack.at(-1)) nl(depth + 1);
    } else if (t.v === ";") (out += ";\n", (line = true), (depth = 0));
    else if (t.t === "comment") (put(t.v.trim()), t.v.startsWith("--") && nl());
    else put(t.v);
  }
  return out.replace(/[ \t]+\n/g, "\n").trim();
}
export function sqlMinify(sql: string): string {
  let out = "", gap = false;
  for (const t of sqlTokens(sql)) {
    if (t.t === "ws" || t.t === "comment") { gap = true; continue; }
    if (gap && out && !/^[(),;=<>!+*/%|]+$/.test(t.v) && !/[(,;=<>!+*/%|]$/.test(out)) out += " ";
    out += t.v;
    gap = false;
  }
  return out;
}
const SQL_F = (id: string, name: string): Tool =>
  S(id, name, "Lay out SQL with one clause per line, indented, and keywords in capitals.", "dev", (s, i) => sqlFormat(s, " ".repeat(Number(i.indent)), i.uppercase !== false), [
    ["select a, b from t where x = 1 and y = 'it''s' order by a", "SELECT\n  a,\n  b\nFROM t\nWHERE\n  x = 1\n  AND y = 'it''s'\nORDER BY\n  a"],
    ["select * from (select id from u) s join v on s.id = v.id", "SELECT\n  *\nFROM (\n  SELECT\n    id\n  FROM u\n) s\nJOIN v\n  ON s.id = v.id"],
  ], [{ name: "indent", kind: "number", value: 2 }, { name: "uppercase", kind: "bool", value: true, label: "Keywords in capitals" }]);
const SQL_M = (id: string, name: string): Tool =>
  S(id, name, "Strip comments and spare whitespace from SQL, keeping strings intact.", "dev", sqlMinify, [
    ["SELECT a ,  b -- cols\nFROM  t\nWHERE x = 'a  b' ;", "SELECT a,b FROM t WHERE x='a  b';"],
    ["/* hi */ select 1", "select 1"],
  ]);

// Syntax highlighting: a small tokenizer per language family, output as standalone HTML.
const LANGS: Record<string, { kw: string; line?: string; block?: [string, string]; tags?: boolean }> = {
  JavaScript: { kw: "await async break case catch class const continue default delete do else export extends false finally for from function if import in instanceof let new null of return super switch this throw true try typeof undefined var void while yield interface type enum implements readonly", line: "//", block: ["/*", "*/"] },
  Python: { kw: "and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield self print", line: "#" },
  SQL: { kw: [...SQL_KW].join(" "), line: "--", block: ["/*", "*/"] },
  JSON: { kw: "true false null" },
  CSS: { kw: "important media import from to", block: ["/*", "*/"] },
  "C / Java / Go / Rust": { kw: "auto break case char const continue default do double else enum extern float for goto if int long register return short signed sizeof static struct switch typedef union unsigned void volatile while class public private protected new this true false null package import func fn let mut impl pub use go defer chan map range string bool", line: "//", block: ["/*", "*/"] },
  Bash: { kw: "if then else elif fi for while do done case esac in function return export local echo exit", line: "#" },
  HTML: { kw: "", block: ["<!--", "-->"], tags: true },
};
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const COLORS: Record<string, string> = { k: "#c678dd", s: "#98c379", n: "#d19a66", c: "#7f848e", t: "#e06c75", a: "#d19a66" };
const reEsc = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
export function highlight(code: string, lang: string): string {
  const L = LANGS[lang] ?? LANGS.JavaScript, kws = new Set(L.kw.split(" ").filter(Boolean)), ci = lang === "SQL";
  const span = (k: string, v: string) => `<span style="color:${COLORS[k]}">${esc(v)}</span>`;
  if (L.tags)
    return code.replace(/<!--[\s\S]*?-->|<\/?[\w-]+|"[^"]*"|'[^']*'|[^<"']+|[\s\S]/g, (m) =>
      m.startsWith("<!--") ? span("c", m) : /^<\/?[\w-]/.test(m) ? esc(m[0] === "<" && m[1] === "/" ? "</" : "<") + span("t", m.replace(/^<\/?/, "")) : /^["']/.test(m) ? span("s", m) : esc(m));
  const parts = [L.block && `${reEsc(L.block[0])}[\\s\\S]*?${reEsc(L.block[1])}`, L.line && `${reEsc(L.line)}[^\\n]*`, `"(?:\\\\.|[^"\\\\])*"|'(?:\\\\.|[^'\\\\])*'|\`(?:\\\\.|[^\`\\\\])*\``, "\\b\\d[\\d_]*(?:\\.\\d+)?(?:e[+-]?\\d+)?\\b|\\b0x[\\da-f]+\\b", "[A-Za-z_$][\\w$]*", "[\\s\\S]"].filter(Boolean);
  return code.replace(new RegExp(parts.join("|"), "gi"), (m) =>
    (L.block && m.startsWith(L.block[0])) || (L.line && m.startsWith(L.line)) ? span("c", m) : /^["'`]/.test(m) ? span("s", m) : /^\d/.test(m) ? span("n", m) : kws.has(ci ? m.toLowerCase() : m) ? span("k", m) : esc(m));
}

// User-agent parsing: ordered rules, first match wins.
const BROWSERS: [string, RegExp][] = [
  ["Googlebot", /Googlebot\/([\d.]+)/], ["Bingbot", /bingbot\/([\d.]+)/], ["Edge", /Edg(?:e|A|iOS)?\/([\d.]+)/], ["Opera", /(?:OPR|Opera)\/([\d.]+)/], ["Samsung Internet", /SamsungBrowser\/([\d.]+)/],
  ["Vivaldi", /Vivaldi\/([\d.]+)/], ["Brave", /Brave\/([\d.]+)/], ["Firefox", /(?:Firefox|FxiOS)\/([\d.]+)/], ["Chrome", /(?:Chrome|CriOS)\/([\d.]+)/], ["Safari", /Version\/([\d.]+).*Safari/], ["Internet Explorer", /(?:MSIE |Trident\/.*rv:)([\d.]+)/],
  ["curl", /curl\/([\d.]+)/], ["Wget", /Wget\/([\d.]+)/], ["Python Requests", /python-requests\/([\d.]+)/],
];
const WIN: Record<string, string> = { "10.0": "10/11", "6.3": "8.1", "6.2": "8", "6.1": "7", "6.0": "Vista", "5.1": "XP" };
export function parseUA(ua: string) {
  const b = BROWSERS.find(([, r]) => r.test(ua)), bv = b && ua.match(b[1])![1];
  let os: [string, string] = ["Unknown", ""], m: RegExpMatchArray | null;
  if ((m = ua.match(/Windows NT ([\d.]+)/))) os = ["Windows", WIN[m[1]] ?? m[1]];
  else if ((m = ua.match(/(?:iPhone|CPU) OS ([\d_]+)/))) os = [/iPad/.test(ua) ? "iPadOS" : "iOS", m[1].replace(/_/g, ".")];
  else if ((m = ua.match(/Android ([\d.]+)/))) os = ["Android", m[1]];
  else if ((m = ua.match(/Mac OS X ([\d_.]+)/))) os = ["macOS", m[1].replace(/_/g, ".")];
  else if (/CrOS/.test(ua)) os = ["Chrome OS", ""];
  else if (/Linux/.test(ua)) os = ["Linux", ""];
  const engine = /Trident/.test(ua) ? "Trident" : /Gecko\/\d/.test(ua) && !/like Gecko/.test(ua) ? "Gecko" : /Chrome\/|CriOS/.test(ua) && !/iPhone|iPad/.test(ua) ? "Blink" : /AppleWebKit/.test(ua) ? "WebKit" : "Unknown";
  const device = /bot|crawl|spider|curl|wget|python/i.test(ua) ? "Bot" : /iPad|Tablet/.test(ua) || (/Android/.test(ua) && !/Mobile/.test(ua)) ? "Tablet" : /Mobi|iPhone|Android/.test(ua) ? "Mobile" : "Desktop";
  return { browser: b?.[0] ?? "Unknown", browserVersion: bv ?? "", engine, os: os[0], osVersion: os[1], device, vendor: /iPhone|iPad|Macintosh/.test(ua) ? "Apple" : /SM-|Samsung/.test(ua) ? "Samsung" : /Pixel/.test(ua) ? "Google" : "" };
}
const UA_CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
const UA_IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Mobile/15E148 Safari/604.1";

const titleCase = (s: string) => s.replace(/[\p{L}\d][^\s-]*/gu, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase());
const csvRows = (s: string, d = ",") => {
  const rows: string[][] = [[]];
  let cell = "", q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) c === '"' ? (s[i + 1] === '"' ? ((cell += '"'), i++) : (q = false)) : (cell += c);
    else if (c === '"') q = true;
    else if (c === d) (rows.at(-1)!.push(cell), (cell = ""));
    else if (c === "\n" || c === "\r") { if (c === "\r" && s[i + 1] === "\n") i++; rows.at(-1)!.push(cell); cell = ""; rows.push([]); }
    else cell += c;
  }
  rows.at(-1)!.push(cell);
  return rows.filter((r) => r.some((c) => c !== ""));
};
const sqlVal = (v: string, nulls: boolean) => (nulls && v === "" ? "NULL" : /^-?\d+(\.\d+)?$/.test(v) && !/^-?0\d/.test(v) ? v : `'${v.replace(/'/g, "''")}'`);

const get = (o: unknown, path: string): unknown => (path === "." || path === "this" ? o : path.split(".").reduce<unknown>((a, k) => (a && typeof a === "object" ? (a as Record<string, unknown>)[k] : undefined), o));
function render(tpl: string, data: unknown): string {
  return tpl
    .replace(/\{\{#each\s+([\w.]+)\s*\}\}([\s\S]*?)\{\{\/each\}\}/g, (_, p, body) => { const v = get(data, p); return Array.isArray(v) ? v.map((x, n) => render(body.replace(/\{\{\s*@index\s*\}\}/g, String(n)), x)).join("") : ""; })
    .replace(/\{\{#if\s+([\w.]+)\s*\}\}([\s\S]*?)(?:\{\{else\}\}([\s\S]*?))?\{\{\/if\}\}/g, (_, p, a, b = "") => render(get(data, p) ? a : b, data))
    .replace(/\{\{\s*([\w.@]+)\s*\}\}/g, (_, p) => { const v = get(data, p); return v === undefined || v === null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v); });
}

const proofpointV3 = (u: string) => {
  const m = u.match(/__(.+?)__;([^!]*)!!/);
  if (!m) return u;
  const reps = [...str(unb64(m[2].replace(/-/g, "+").replace(/_/g, "/")))];
  return m[1].replace(/\*\*(.)|\*/g, (_, n) => (n ? reps.splice(0, "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_".indexOf(n) + 2).join("") : reps.shift() ?? "*"));
};
export function unwrapLink(u: string): string {
  let m: RegExpMatchArray | null;
  if (/safelinks\.protection\.outlook\.com/i.test(u) && (m = u.match(/[?&]url=([^&]+)/))) return decodeURIComponent(m[1]);
  if (/urldefense\.proofpoint\.com\/v2/.test(u) && (m = u.match(/[?&]u=([^&]+)/))) return decodeURIComponent(m[1].replace(/-/g, "%").replace(/_/g, "/"));
  if (/urldefense\.com\/v3/.test(u)) return proofpointV3(u);
  if ((m = u.match(/^https?:\/\/(?:www\.)?google\.[a-z.]+\/url\?.*?[?&](?:q|url)=([^&]+)/))) return decodeURIComponent(m[1]);
  return u;
}

const category = (c: string) => {
  const cats: [string, string][] = [["Lu", "Uppercase letter"], ["Ll", "Lowercase letter"], ["Lt", "Titlecase letter"], ["Lm", "Modifier letter"], ["Lo", "Other letter"], ["Mn", "Nonspacing mark"], ["Mc", "Spacing mark"], ["Me", "Enclosing mark"], ["Nd", "Decimal digit"], ["Nl", "Letter number"], ["No", "Other number"], ["Pc", "Connector punctuation"], ["Pd", "Dash punctuation"], ["Ps", "Open punctuation"], ["Pe", "Close punctuation"], ["Pi", "Initial quote"], ["Pf", "Final quote"], ["Po", "Other punctuation"], ["Sm", "Math symbol"], ["Sc", "Currency symbol"], ["Sk", "Modifier symbol"], ["So", "Other symbol"], ["Zs", "Space separator"], ["Zl", "Line separator"], ["Zp", "Paragraph separator"], ["Cc", "Control"], ["Cf", "Format"], ["Co", "Private use"], ["Cs", "Surrogate"]];
  return cats.find(([k]) => new RegExp(`^\\p{${k}}$`, "u").test(c))?.[1] ?? "Unassigned";
};

export const tools: Tool[] = [
  conv("ascii-converter", "Text ⇄ ASCII Codes", (s) => cps(s).join(" "), (s) => String.fromCodePoint(...s.trim().split(/[\s,]+/).filter(Boolean).map(Number)), [
    [{ text: "Hi!" }, "72 105 33"], [{ text: "72, 105 33", mode: "Decode" }, "Hi!"],
  ]),
  conv("binary-converter", "Text ⇄ Binary", (s) => bytesTo(s, 2, 8), (s) => bytesFrom(s.replace(/[^01\s]/g, "").replace(/\s+/g, "").replace(/(.{8})/g, "$1 "), 2), [
    [{ text: "Hi" }, "01001000 01101001"], [{ text: "0100100001101001", mode: "Decode" }, "Hi"], [{ text: "é" }, "11000011 10101001"],
  ]),
  conv("code-point-converter", "Text ⇄ Unicode Code Points", (s) => cps(s).map((c) => "U+" + c.toString(16).toUpperCase().padStart(4, "0")).join(" "), (s) => String.fromCodePoint(...[...s.matchAll(/(?:U\+|0x|\\u)?([0-9a-f]{2,6})/gi)].map((m) => parseInt(m[1], 16))), [
    [{ text: "A😀" }, "U+0041 U+1F600"], [{ text: "U+0048 U+0069", mode: "Decode" }, "Hi"],
  ]),
  conv("octal-converter", "Text ⇄ Octal", (s) => bytesTo(s, 8, 3), (s) => bytesFrom(s, 8), [
    [{ text: "Hi" }, "110 151"], [{ text: "110 151 41", mode: "Decode" }, "Hi!"],
  ]),
  T({
    id: "query-string-builder", name: "Query String Builder", summary: "Build a URL query string from key=value lines, or break one back into lines.", group: "network",
    in: [{ name: "params", kind: "long", hint: "one key=value per line" }, { name: "base", label: "Base URL" }, { name: "mode", kind: "choice", options: ["Build", "Parse"], value: "Build" }, { name: "plus", kind: "bool", label: "Spaces as +" }],
    run: (i) => {
      if (i.mode === "Parse") {
        const q = String(i.params ?? "").replace(/^[^?]*\?/, "").replace(/#.*$/, "");
        return q.split("&").filter(Boolean).map((p) => p.split("=").map((x) => decodeURIComponent(x.replace(/\+/g, " "))).join("=")).join("\n");
      }
      const e = (s: string) => (i.plus ? encodeURIComponent(s).replace(/%20/g, "+") : encodeURIComponent(s));
      const q = lines(i.params).filter((l) => l.trim()).map((l) => { const k = l.indexOf("="); return k < 0 ? e(l.trim()) : `${e(l.slice(0, k).trim())}=${e(l.slice(k + 1).trim())}`; }).join("&");
      const base = String(i.base ?? "").trim();
      return base ? base + (base.includes("?") ? (base.endsWith("?") || base.endsWith("&") ? "" : "&") : "?") + q : q;
    },
    tests: [[{ params: "q=hello world\nlang=en&fr", base: "https://x.io/search" }, "https://x.io/search?q=hello%20world&lang=en%26fr"], [{ params: "https://x.io/?a=1&b=two+words", mode: "Parse" }, "a=1\nb=two words"]],
  }),
  T({
    id: "rake", name: "RAKE", summary: "Pull key phrases out of text with Rapid Automatic Keyword Extraction.", group: "text",
    in: [{ name: "text", kind: "long" }, { name: "wordDelimiter", value: "\\s", label: "Word delimiter (regex)" }, { name: "sentenceDelimiter", value: "\\.\\s|\\n|[!?;,:]", label: "Sentence delimiter (regex)" }, { name: "stopWords", kind: "long", label: "Extra stop words (comma separated)", value: "" }],
    run: (i) => {
      const stop = new Set([...STOP, ...String(i.stopWords).split(",").map((w) => w.trim().toLowerCase()).filter(Boolean)]);
      const phrases: string[][] = [];
      for (const sent of String(i.text ?? "").toLowerCase().split(new RegExp(i.sentenceDelimiter))) {
        let cur: string[] = [];
        for (const w of sent.split(new RegExp(i.wordDelimiter)).map((w) => w.replace(/^[^\p{L}\d]+|[^\p{L}\d]+$/gu, ""))) {
          if (!w || stop.has(w)) { if (cur.length) phrases.push(cur); cur = []; } else cur.push(w);
        }
        if (cur.length) phrases.push(cur);
      }
      const freq = new Map<string, number>(), deg = new Map<string, number>();
      for (const p of phrases) for (const w of p) (freq.set(w, (freq.get(w) ?? 0) + 1), deg.set(w, (deg.get(w) ?? 0) + p.length));
      const seen = new Map<string, number>();
      for (const p of phrases) seen.set(p.join(" "), p.reduce((a, w) => a + deg.get(w)! / freq.get(w)!, 0));
      return [...seen].sort((a, b) => b[1] - a[1]).map(([p, s]) => `${+s.toFixed(2)}\t${p}`).join("\n");
    },
    tests: [
      [{ text: "Compatibility of systems of linear constraints over the set of natural numbers." }, "4\tlinear constraints\n4\tnatural numbers\n1\tcompatibility\n1\tsystems\n1\tset"],
      [{ text: "the and of" }, ""],
    ],
  }),
  T({
    id: "regex-escape", name: "Regex Escape", summary: "Escape regex special characters so text matches literally, or undo it.", group: "dev",
    in: [{ name: "text", kind: "long" }, { name: "mode", kind: "choice", options: ["Escape", "Unescape"], value: "Escape" }],
    run: (i) => (i.mode === "Unescape" ? String(i.text ?? "").replace(/\\([.*+?^${}()|[\]\\/-])/g, "$1") : reEsc(String(i.text ?? ""))),
    tests: [[{ text: "1+1=2? (yes) $5" }, "1\\+1=2\\? \\(yes\\) \\$5"], [{ text: "a\\.b\\*", mode: "Unescape" }, "a.b*"]],
  }),
  T({
    id: "regex-library", name: "Regex Patterns", summary: "Ready-made regular expressions for common things, tried on your text.", group: "dev",
    in: [{ name: "pattern", kind: "choice", options: Object.keys(PATTERNS), value: "Email address" }, { name: "text", kind: "long", label: "Text to try it on" }],
    run: (i) => { const p = PATTERNS[i.pattern] ?? PATTERNS["Email address"]; return { pattern: p, matches: run(p, "gu", String(i.text ?? "")).map((m) => m[0]) }; },
    tests: [
      [{ pattern: "Email address", text: "mail bob@ex.com or ann.lee+x@mail.co.uk" }, { pattern: PATTERNS["Email address"], matches: ["bob@ex.com", "ann.lee+x@mail.co.uk"] }],
      [{ pattern: "IPv4 address", text: "1.2.3.4 and 256.1.1.1 and 10.0.0.255" }, (o) => JSON.stringify((o as { matches: string[] }).matches) === '["1.2.3.4","10.0.0.255"]'],
    ],
  }),
  T({
    id: "regex-memo", name: "Regex Memo", summary: "A regular expression cheat sheet, filterable by keyword.", group: "dev",
    in: [{ name: "filter", hint: "e.g. look, group, flag" }],
    run: (i) => { const f = String(i.filter ?? "").trim().toLowerCase(); return f ? MEMO.split("\n").filter((l) => l.toLowerCase().includes(f)).join("\n") : MEMO; },
    tests: [[{}, MEMO], [{ filter: "lookaround" }, "Lookaround"]],
  }),
  T({
    id: "regex-splitter", name: "Regex Splitter", summary: "Split text wherever a regular expression matches.", group: "dev",
    in: [{ name: "text", kind: "long" }, { name: "pattern", value: "[,;]\\s*" }, { name: "flags", value: "" }, { name: "dropEmpty", kind: "bool", value: true, label: "Drop empty pieces" }],
    run: (i) => errOf(() => String(i.text ?? "").split(new RegExp(i.pattern, i.flags)).filter((p) => p !== undefined && (!i.dropEmpty || p !== "")).join("\n")),
    tests: [[{ text: "a, b;c,,d" }, "a\nb\nc\nd"], [{ text: "1x2X3", pattern: "x", flags: "i" }, "1\n2\n3"]],
  }),
  T({
    id: "regex-tester", name: "Regex Tester", summary: "Test a regular expression: every match with its position and groups.", group: "dev",
    in: [{ name: "pattern", value: "(\\w+)@(\\w+)\\.com" }, { name: "flags", value: "g" }, { name: "text", kind: "long" }],
    run: (i) => errOf(() => { const ms = run(i.pattern, i.flags, String(i.text ?? "")); return { count: ms.length, matches: ms.map((m) => ({ match: m[0], index: m.index, groups: m.slice(1), ...(m.groups && { named: m.groups }) })) }; }),
    tests: [
      [{ text: "a@b.com, c@d.com" }, { count: 2, matches: [{ match: "a@b.com", index: 0, groups: ["a", "b"] }, { match: "c@d.com", index: 9, groups: ["c", "d"] }] }],
      [{ pattern: "(?<y>\\d{4})", flags: "", text: "in 2024" }, { count: 1, matches: [{ match: "2024", index: 3, groups: ["2024"], named: { y: "2024" } }] }],
      [{ pattern: "(", text: "x" }, (o) => String(o).startsWith("Error:")],
    ],
  }),
  T({
    id: "regular-expression", name: "Regular Expression", summary: "Run a regex (yours or a built-in one) and highlight or list matches and groups.", group: "dev",
    in: [{ name: "text", kind: "long" }, { name: "builtIn", kind: "choice", options: ["User defined", ...Object.keys(PATTERNS)], value: "User defined", label: "Built-in pattern" }, { name: "pattern", value: "" }, { name: "flags", value: "gim" }, { name: "output", kind: "choice", options: ["Highlight matches", "List matches", "List capture groups", "List matches with capture groups"], value: "Highlight matches" }],
    run: (i) => errOf(() => {
      const p = i.builtIn !== "User defined" && PATTERNS[i.builtIn] ? PATTERNS[i.builtIn] : String(i.pattern), text = String(i.text ?? ""), ms = run(p, String(i.flags).replace(/[^gimsuy]/g, "") + (/\\p\{/.test(p) && !String(i.flags).includes("u") ? "u" : ""), text);
      if (i.output === "List matches") return ms.map((m) => m[0]).join("\n");
      if (i.output === "List capture groups") return ms.map((m) => m.slice(1).join("\n")).join("\n");
      if (i.output === "List matches with capture groups") return ms.map((m) => [m[0], ...m.slice(1).map((g) => `  ${g}`)].join("\n")).join("\n");
      let out = "", at = 0;
      for (const m of ms) (out += text.slice(at, m.index) + `[[${m[0]}]]`), (at = m.index! + m[0].length);
      return `${out + text.slice(at)}\n\nTotal found: ${ms.length}`;
    }),
    tests: [
      [{ text: "cat bat rat", pattern: "[cb]at" }, "[[cat]] [[bat]] rat\n\nTotal found: 2"],
      [{ text: "k1=v1 k2=v2", pattern: "(\\w+)=(\\w+)", output: "List matches with capture groups" }, "k1=v1\n  k1\n  v1\nk2=v2\n  k2\n  v2"],
      [{ text: "see https://a.io/x now", builtIn: "URL", output: "List matches" }, "https://a.io/x"],
    ],
  }),
  T({
    id: "register", name: "Register", summary: "Capture parts of the input with a regex into registers $R0, $R1… and fill them into a template.", group: "dev",
    in: [{ name: "text", kind: "long" }, { name: "pattern", value: "([\\s\\S]*)" }, { name: "caseInsensitive", kind: "bool", value: true }, { name: "multiline", kind: "bool" }, { name: "template", kind: "long", hint: "e.g. key=$R0 iv=$R1 (empty: list the registers)" }],
    run: (i) => errOf(() => {
      const m = new RegExp(i.pattern, (i.caseInsensitive ? "i" : "") + (i.multiline ? "m" : "")).exec(String(i.text ?? ""));
      if (!m) return "No match";
      const regs = m.slice(1).map((g) => g ?? "");
      return i.template ? String(i.template).replace(/\$R(\d+)/g, (a, n) => regs[+n] ?? a) : regs.map((r, n) => `$R${n} = ${r}`).join("\n");
    }),
    tests: [
      [{ text: "key: abc, iv: 123", pattern: "key: (\\w+), iv: (\\w+)" }, "$R0 = abc\n$R1 = 123"],
      [{ text: "user=ann", pattern: "user=(\\w+)", template: "Hello $R0 ($R5)" }, "Hello ann ($R5)"],
    ],
  }),
  S("remove-ansiescape-codes", "Remove ANSI Escape Codes", "Strip terminal colour and cursor escape codes from text.", "text", (s) => s.replace(/\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-Z\\-_]/g, ""), [
    ["\x1b[1;31mred\x1b[0m plain", "red plain"], ["\x1b]0;title\x07ok\x1b[2K", "ok"],
  ]),
  S("remove-line-numbers", "Remove Line Numbers", "Remove the line numbers at the start of each line.", "text", (s) => lines(s).map((l) => l.replace(/^\s*\d+(?:[.:)|]\s?|\s+)/, "")).join("\n"), [
    ["1 first\n2. second\n 10: tenth", "first\nsecond\ntenth"], ["no numbers", "no numbers"],
  ]),
  T({
    id: "remove-null-bytes", name: "Remove Null Bytes", summary: "Drop every 0x00 byte from the data.", group: "data",
    in: [...binIn("input", "Hex"), outIn("Hex")],
    run: (i) => emit(read(i).filter((b) => b !== 0), i),
    tests: [[{ input: "41 00 42 00 00 43" }, "414243"], [{ input: "a\0b", inputFormat: "UTF-8", outputFormat: "UTF-8" }, "ab"]],
  }),
  S("remove-whitespace", "Remove Whitespace", "Strip spaces, tabs, line breaks and other whitespace you choose.", "text", (s, i) => {
    const cls = [i.spaces && " ", i.carriageReturns && "\\r", i.lineFeeds && "\\n", i.tabs && "\\t", i.formFeeds && "\\f", i.fullStops && "\\."].filter(Boolean).join("");
    return cls ? s.replace(new RegExp(`[${cls}]`, "g"), "") : s;
  }, [["a b\tc\r\nd.", "abcd."], [{ text: "a b\nc", lineFeeds: false }, "ab\nc"]], [
    { name: "spaces", kind: "bool", value: true }, { name: "carriageReturns", kind: "bool", value: true }, { name: "lineFeeds", kind: "bool", value: true }, { name: "tabs", kind: "bool", value: true }, { name: "formFeeds", kind: "bool", value: true }, { name: "fullStops", kind: "bool", value: false },
  ]),
  S("reverse", "Reverse", "Reverse text by character, by byte, or by line.", "text", (s, i) => (i.by === "Line" ? lines(s).reverse().join("\n") : i.by === "Byte" ? str(utf8(s).reverse()) : [...s].reverse().join("")), [
    ["Hello 😀", "😀 olleH"], [{ text: "a\nb\nc", by: "Line" }, "c\nb\na"],
  ], [{ name: "by", kind: "choice", options: ["Character", "Byte", "Line"], value: "Character" }]),
  S("sentence-case", "Sentence case", "Lowercase everything, then capitalise the first letter of each sentence.", "text", (s) => s.toLowerCase().replace(/(^\s*|[.!?]\s+)(\p{L})/gu, (_, a, c) => a + c.toUpperCase()), [
    ["HELLO there. how ARE you? fine!", "Hello there. How are you? Fine!"], ["", ""],
  ]),
  S("title-case", "Title Case", "Capitalise the first letter of every word.", "text", titleCase, [["the QUICK brown-fox", "The Quick Brown-Fox"], ["élan vital 2x", "Élan Vital 2x"]]),
  S("swap-case", "Swap Case", "Turn capitals into small letters and small letters into capitals.", "text", (s) => [...s].map((c) => (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase())).join(""), [["Hello World 1", "hELLO wORLD 1"], ["ÉTÉ ß", "été SS"]]),
  S("to-camel-case", "To Camel Case", "Join words into camelCase.", "text", (s) => words(s).map((w, n) => (n ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase())).join(""), [
    ["hello world-foo_bar", "helloWorldFooBar"], ["XMLHttpRequest id", "xmlHttpRequestId"],
  ]),
  S("to-case-insensitive-regex", "To Case Insensitive Regex", "Rewrite a pattern so every letter matches either case, e.g. abc → [aA][bB][cC].", "dev", (s) => s.replace(/\\.|\[[^\]]*\]|\p{L}/gu, (m) => (m.length === 1 && m.toLowerCase() !== m.toUpperCase() ? `[${m.toLowerCase()}${m.toUpperCase()}]` : m)), [
    ["abc1", "[aA][bB][cC]1"], ["a\\d[x]", "[aA]\\d[x]"],
  ]),
  ...(["difference", "intersection", "union", "symmetric-difference"] as const).map((op) => {
    const name = op === "symmetric-difference" ? "Symmetric Difference" : op[0].toUpperCase() + op.slice(1);
    const f = (a: string[], b: string[]) => (op === "union" ? [...new Set([...a, ...b])] : op === "intersection" ? a.filter((x) => b.includes(x)) : op === "difference" ? a.filter((x) => !b.includes(x)) : [...a.filter((x) => !b.includes(x)), ...b.filter((x) => !a.includes(x))]);
    const want: Record<string, string> = { difference: "1,2", intersection: "3", union: "1,2,3,4,5", "symmetric-difference": "1,2,4,5" };
    return S(op === "symmetric-difference" ? op : `set-${op}`, op === "symmetric-difference" ? name : `Set ${name}`, `${name} of two lists (samples split by a blank line, items by a comma).`, "data", (s, i) => {
      const sd = unescapeText(i.sampleDelimiter), id = unescapeText(i.itemDelimiter), sets = s.split(sd).map((x) => [...new Set(x.split(id))]);
      if (sets.length < 2) return "Error: need two samples separated by the sample delimiter";
      return sets.slice(1).reduce(f, sets[0]).join(id);
    }, [["1,2,3\n\n3,4,5", want[op]], [{ text: "a b\n\na c", itemDelimiter: " " }, { difference: "b", intersection: "a", union: "a b c", "symmetric-difference": "b c" }[op]]], [
      { name: "sampleDelimiter", value: "\\n\\n" }, { name: "itemDelimiter", value: "," },
    ]);
  }),
  S("split", "Split", "Split text on a delimiter and join the pieces with another.", "text", (s, i) => errOf(() => s.split(i.regex ? new RegExp(i.splitOn) : unescapeText(i.splitOn)).join(unescapeText(i.joinWith))), [
    ["a,b,c", "a\nb\nc"], [{ text: "1 2  3", splitOn: "\\s+", regex: true, joinWith: "-" }, "1-2-3"],
  ], [{ name: "splitOn", value: "," }, { name: "joinWith", value: "\\n" }, { name: "regex", kind: "bool", label: "Split on a regex" }]),
  S("substitute", "Substitute", "Swap each character in one alphabet for the matching one in another.", "crypto", (s, i) => {
    const from = [...unescapeText(i.plaintext)], to = [...unescapeText(i.ciphertext)], map = new Map(from.map((c, n) => [c, to[n] ?? c]));
    return [...s].map((c) => map.get(c) ?? (i.ignoreCase && map.has(c.toUpperCase()) ? map.get(c.toUpperCase())!.toLowerCase() : c)).join("");
  }, [["HELLO", "EBIIL"], [{ text: "Hello!", ignoreCase: true }, "Ebiil!"]], [
    { name: "plaintext", value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ", label: "Plaintext alphabet" }, { name: "ciphertext", value: "XYZABCDEFGHIJKLMNOPQRSTUVW", label: "Ciphertext alphabet" }, { name: "ignoreCase", kind: "bool", label: "Map lowercase too" },
  ]),
  T({
    id: "template", name: "Template", summary: "Fill {{placeholders}} in a template from JSON data (with {{#each}} and {{#if}}).", group: "dev",
    in: [{ name: "data", kind: "long", label: "JSON data" }, { name: "template", kind: "long", value: "Hello {{name}}!" }],
    run: (i) => errOf(() => render(String(i.template), JSON.parse(String(i.data || "{}")))),
    tests: [
      [{ data: '{"name":"Ann","user":{"age":30}}', template: "{{ name }} is {{user.age}}" }, "Ann is 30"],
      [{ data: '{"xs":[{"n":1},{"n":2}],"ok":false}', template: "{{#each xs}}[{{@index}}:{{n}}]{{/each}}{{#if ok}}yes{{else}}no{{/if}}" }, "[0:1][1:2]no"],
    ],
  }),
  S("text-statistics", "Text Statistics", "Counts of characters, words, sentences, lines and more.", "text", (s) => {
    const w = s.match(/[\p{L}\p{N}'’-]+/gu) ?? [];
    return {
      characters: [...s].length, charactersNoSpaces: [...s.replace(/\s/g, "")].length, bytes: utf8(s).length, words: w.length, uniqueWords: new Set(w.map((x) => x.toLowerCase())).size,
      sentences: (s.match(/[^.!?]*[\p{L}\p{N}][^.!?]*(?:[.!?]+|$)/gu) ?? []).length, lines: s ? lines(s).length : 0, paragraphs: s.split(/\n\s*\n/).filter((p) => p.trim()).length,
      letters: (s.match(/\p{L}/gu) ?? []).length, digits: (s.match(/\p{N}/gu) ?? []).length, spaces: (s.match(/\s/g) ?? []).length,
      averageWordLength: w.length ? +(w.join("").length / w.length).toFixed(2) : 0, longestWord: w.reduce((a, b) => (b.length > a.length ? b : a), ""), readingMinutes: Math.ceil(w.length / 230),
    };
  }, [
    ["Hi there. How are you?\n\nFine 2!", { characters: 31, charactersNoSpaces: 24, bytes: 31, words: 7, uniqueWords: 7, sentences: 3, lines: 3, paragraphs: 2, letters: 20, digits: 1, spaces: 7, averageWordLength: 3, longestWord: "there", readingMinutes: 1 }],
    ["", { characters: 0, charactersNoSpaces: 0, bytes: 0, words: 0, uniqueWords: 0, sentences: 0, lines: 0, paragraphs: 0, letters: 0, digits: 0, spaces: 0, averageWordLength: 0, longestWord: "", readingMinutes: 0 }],
  ]),
  S("text-to-nato-alphabet", "Text To NATO Alphabet", "Spell text out in the NATO phonetic alphabet.", "text", (s) =>
    s.trim().split(/\s+/).filter(Boolean).map((w) => [...w].map((c) => (/[a-z]/i.test(c) ? NATO[c.toUpperCase().charCodeAt(0) - 65] : /\d/.test(c) ? DIGITS[+c] : c)).join(" ")).join(" / "), [
    ["SOS 1", "Sierra Oscar Sierra / One"], ["a-b", "Alfa - Bravo"],
  ]),
  S("to-morse-code", "To Morse Code", "Translate text into Morse code.", "encode", (s, i) => {
    const ld = DELIMS[i.letterDelimiter] ?? " ", wd = DELIMS[i.wordDelimiter] ?? "\n";
    const sym = (c: string) => (i.format === "_/." ? c.replace(/-/g, "_") : i.format === "Dash/Dot" ? c.replace(/./g, (x) => (x === "-" ? "Dash" : "Dot")) : c);
    return s.toUpperCase().split(/\s+/).filter(Boolean).map((w) => [...w].map((c) => MORSE[c]).filter(Boolean).map(sym).join(ld)).join(wd);
  }, [["SOS help", "... --- ...\n.... . .-.. .--."], [{ text: "Hi!", letterDelimiter: "Forward slash", format: "_/." }, "..../../_._.__"]], [
    { name: "format", kind: "choice", options: ["-/.", "_/.", "Dash/Dot"], value: "-/." }, delimIn("Space", "letterDelimiter"), delimIn("Line feed", "wordDelimiter"),
  ]),
  S("to-braille", "To Braille", "Turn text into Unicode Braille cells (Braille ASCII).", "encode", (s) => [...s.toUpperCase()].map((c) => (BRAILLE.includes(c) ? String.fromCharCode(0x2800 + BRAILLE.indexOf(c)) : c)).join(""), [
    ["Hello", "⠓⠑⠇⠇⠕"], ["ab 12", "⠁⠃⠀⠂⠆"],
  ]),
  S("whitespace-visualizer", "Whitespace Visualizer", "Make spaces, tabs, line breaks and invisible characters visible.", "text", (s) =>
    s.replace(/\r\n|[\s​-‍⁠﻿]/g, (c) => ({ " ": "·", "\t": "→", "\n": "↵\n", "\r\n": "␍↵\n", "\r": "␍", " ": "⍽", "\f": "␌", "\v": "␋", "​": "[ZWSP]", "‌": "[ZWNJ]", "‍": "[ZWJ]", "⁠": "[WJ]", "﻿": "[BOM]" })[c] ?? `[U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}]`), [
    ["a b\tc\nd", "a·b→c↵\nd"], ["x y​ ", "x⍽y[ZWSP][U+2003]"],
  ]),
  S("string-obfuscator", "String Obfuscator", "Mask the middle of a secret, keeping a few characters at each end.", "text", (s, i) => {
    const c = [...s], a = Math.max(0, Number(i.keepFirst)), b = Math.max(0, Number(i.keepLast));
    if (a + b >= c.length) return s;
    return c.map((x, n) => (n < a || n >= c.length - b || (i.keepSpaces && /\s/.test(x)) ? x : "*")).join("");
  }, [["sk_live_1234567890", "sk_l**********7890"], [{ text: "John Smith", keepFirst: 1, keepLast: 1 }, "J*** ****h"], ["abc", "abc"]], [
    { name: "keepFirst", kind: "number", value: 4 }, { name: "keepLast", kind: "number", value: 4 }, { name: "keepSpaces", kind: "bool", value: true },
  ]),
  S("unicode-text-format", "Unicode Text Format", "Underline or strike through text with Unicode combining marks.", "text", (s, i) => [...s].map((c) => c + (i.underline ? "̲" : "") + (i.strikethrough ? "̶" : "")).join(""), [
    [{ text: "ab", underline: true }, "a̲b̲"], [{ text: "x", underline: true, strikethrough: true }, "x̶̲"],
  ], [{ name: "underline", kind: "bool", value: true }, { name: "strikethrough", kind: "bool", value: false }]),
  S("strip-httpheaders", "Strip HTTP Headers", "Remove the request/status line and headers, leaving only the body.", "network", (s) => { const m = /\r?\n\r?\n/.exec(s); return m && /^(?:[A-Z]+ \S+ HTTP\/|HTTP\/)/.test(s) ? s.slice(m.index + m[0].length) : s; }, [
    ["HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\n\r\nbody here", "body here"], ["just text\n\nmore", "just text\n\nmore"],
  ]),
  S("safelink-decoder", "Safelink Decoder", "Unwrap Outlook Safe Links, Proofpoint URL Defense and Google redirect links back to the real URL.", "network", (s) => lines(s).map((l) => unwrapLink(l.trim())).join("\n"), [
    ["https://eur02.safelinks.protection.outlook.com/?url=https%3A%2F%2Fexample.com%2Fpage%3Fa%3D1&data=05%7C01", "https://example.com/page?a=1"],
    ["https://urldefense.proofpoint.com/v2/url?u=https-3A__example.com_a-3Fb-3D1&d=DwMF", "https://example.com/a?b=1"],
    ["https://urldefense.com/v3/__https://example.com/a?b=1*c__;Jg!!ABC", "https://example.com/a?b=1&c"],
  ]),
  T({
    id: "utm-builder", name: "UTM Link Builder", summary: "Add campaign tracking (utm_*) parameters to a link.", group: "business",
    in: [{ name: "url", label: "Website URL" }, { name: "source", value: "" }, { name: "medium", value: "" }, { name: "campaign", value: "" }, { name: "term", value: "" }, { name: "content", value: "" }],
    run: (i) => {
      const u = String(i.url ?? "").trim(), hash = u.includes("#") ? u.slice(u.indexOf("#")) : "", base = hash ? u.slice(0, u.indexOf("#")) : u;
      const q = (["source", "medium", "campaign", "term", "content"] as const).filter((k) => String(i[k] ?? "").trim()).map((k) => `utm_${k}=${encodeURIComponent(String(i[k]).trim())}`).join("&");
      return q ? base + (base.includes("?") ? "&" : "?") + q + hash : u;
    },
    tests: [[{ url: "https://shop.io/p?id=3#top", source: "news letter", medium: "email", campaign: "spring" }, "https://shop.io/p?id=3&utm_source=news%20letter&utm_medium=email&utm_campaign=spring#top"], [{ url: "https://a.io" }, "https://a.io"]],
  }),
  S("user-agent", "User-Agent Inspector", "Say which browser, OS and device a user-agent string describes.", "network", (s) => { const u = parseUA(s); return `${u.browser} ${u.browserVersion} on ${u.os} ${u.osVersion} (${u.device}, ${u.engine})`.replace(/ +/g, " ").replace(/ \(/, " ("); }, [
    [UA_CHROME, "Chrome 120.0.0.0 on Windows 10/11 (Desktop, Blink)"], [UA_IPHONE, "Safari 17.1 on iOS 17.1 (Mobile, WebKit)"],
  ]),
  S("user-agent-parser", "User Agent Parser", "Break a user-agent string into browser, engine, OS and device.", "network", parseUA, [
    [UA_CHROME, { browser: "Chrome", browserVersion: "120.0.0.0", engine: "Blink", os: "Windows", osVersion: "10/11", device: "Desktop", vendor: "" }],
    ["Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/23.0 Chrome/115.0.0.0 Mobile Safari/537.36", { browser: "Samsung Internet", browserVersion: "23.0", engine: "Blink", os: "Android", osVersion: "14", device: "Mobile", vendor: "Samsung" }],
    ["Mozilla/5.0 (X11; Linux x86_64; rv:121.0) Gecko/20100101 Firefox/121.0", { browser: "Firefox", browserVersion: "121.0", engine: "Gecko", os: "Linux", osVersion: "", device: "Desktop", vendor: "" }],
  ]),
  SQL_F("sql-formatter", "SQL Formatter"), SQL_F("sql-prettify", "SQL Prettify"), SQL_F("sqlbeautify", "SQL Beautify"),
  SQL_M("sql-minifier", "SQL Minifier"), SQL_M("sqlminify", "SQL Minify"),
  S("sql-in-clause", "SQL IN Clause Generator", "Turn a list of values into a SQL IN (...) clause.", "dev", (s, i) => {
    const vs = [...new Set(s.split(/[\n,]+/).map((v) => v.trim()).filter(Boolean))];
    const q = (v: string) => (i.quote === "Never" || (i.quote === "Auto" && /^-?\d+(\.\d+)?$/.test(v)) ? v : `'${v.replace(/'/g, "''")}'`);
    return `${i.column ? `${i.column} ` : ""}IN (${vs.map(q).join(", ")})`;
  }, [["apple\nO'Neil\napple", "IN ('apple', 'O''Neil')"], [{ text: "1, 2,3", column: "id" }, "id IN (1, 2, 3)"]], [
    { name: "column", value: "" }, { name: "quote", kind: "choice", options: ["Auto", "Always", "Never"], value: "Auto" },
  ]),
  S("sql-insert-generator", "SQL INSERT Generator", "Turn CSV (first row = column names) into SQL INSERT statements.", "dev", (s, i) => {
    const [head, ...rows] = csvRows(s, i.delimiter === "Tab" ? "\t" : i.delimiter === "Semicolon" ? ";" : ",");
    if (!head) return "";
    const cols = head.map((c) => c.trim()).join(", "), vals = rows.map((r) => `(${head.map((_, n) => sqlVal(r[n] ?? "", !!i.emptyAsNull)).join(", ")})`);
    return i.multiRow ? `INSERT INTO ${i.table} (${cols}) VALUES\n  ${vals.join(",\n  ")};` : vals.map((v) => `INSERT INTO ${i.table} (${cols}) VALUES ${v};`).join("\n");
  }, [
    ["id,name\n1,Ann\n2,\"O'Neil, Jr\"", "INSERT INTO my_table (id, name) VALUES (1, 'Ann');\nINSERT INTO my_table (id, name) VALUES (2, 'O''Neil, Jr');"],
    [{ text: "a;b\n007;\n", table: "t", delimiter: "Semicolon", multiRow: true, emptyAsNull: true }, "INSERT INTO t (a, b) VALUES\n  ('007', NULL);"],
  ], [{ name: "table", value: "my_table" }, { name: "delimiter", kind: "choice", options: ["Comma", "Semicolon", "Tab"], value: "Comma" }, { name: "multiRow", kind: "bool", label: "One statement for all rows" }, { name: "emptyAsNull", kind: "bool", label: "Empty cells as NULL" }]),
  T({
    id: "syntax-highlighter", name: "Syntax Highlighter", summary: "Colour code (keywords, strings, numbers, comments) as a shareable HTML page.", group: "dev",
    in: [{ name: "code", kind: "long" }, { name: "language", kind: "choice", options: Object.keys(LANGS), value: "JavaScript" }, { name: "output", kind: "choice", options: ["HTML file", "HTML text"], value: "HTML text" }],
    run: (i) => {
      const body = highlight(String(i.code ?? ""), i.language);
      return i.output === "HTML file" ? file("highlighted.html", `<!DOCTYPE html><meta charset="utf-8"><pre style="background:#282c34;color:#abb2bf;padding:12px;font:13px monospace">${body}</pre>`, "text/html") : body;
    },
    tests: [
      [{ code: 'const x = "hi"; // c' }, '<span style="color:#c678dd">const</span> x = <span style="color:#98c379">"hi"</span>; <span style="color:#7f848e">// c</span>'],
      [{ code: "SELECT 1 from t", language: "SQL" }, '<span style="color:#c678dd">SELECT</span> <span style="color:#d19a66">1</span> <span style="color:#c678dd">from</span> t'],
      [{ code: "<b>x</b>", language: "HTML", output: "HTML file" }, (o) => typeof o === "object" && (o as { mime: string }).mime === "text/html"],
    ],
  }),
  S("unescape-string", "Unescape String", "Turn escape sequences like \\n, \\t, \\x41, \\u00e9 and \\u{1F600} into the characters they stand for.", "dev", unescapeText, [
    ["a\\tb\\n\\x41\\u00e9\\u{1F600}\\\\", "a\tb\nAé😀\\"], ["\\101\\'q\\'", "A'q'"],
  ]),
  S("unescape-unicode-characters", "Unescape Unicode Characters", "Turn \\u, %u or U+ escapes back into characters.", "encode", (s, i) => {
    // \uD83D\uDE00 decodes to two surrogate halves that join into one character.
    return s.replace(new RegExp(`${reEsc(String(i.prefix))}([0-9a-fA-F]{4,6})`, "g"), (_, h) => String.fromCodePoint(parseInt(h, 16)));
  }, [["\\u0048\\u0069 \\ud83d\\ude00", "Hi 😀"], [{ text: "U+0041U+00E9", prefix: "U+" }, "Aé"]], [{ name: "prefix", kind: "choice", options: ["\\u", "%u", "U+"], value: "\\u" }]),
  T({
    id: "unicode-converter", name: "Unicode Escape Converter", summary: "Escape non-ASCII (or all) characters as \\uXXXX, \\u{…}, &#x…; or U+, or decode them.", group: "encode",
    in: [{ name: "text", kind: "long" }, { name: "mode", kind: "choice", options: ["Escape", "Unescape"], value: "Escape" }, { name: "style", kind: "choice", options: ["\\uXXXX", "\\u{X}", "&#xX;", "U+X"], value: "\\uXXXX" }, { name: "all", kind: "bool", label: "Escape ASCII too" }],
    run: (i) => {
      const s = String(i.text ?? "");
      if (i.mode === "Unescape")
        return s.replace(/\\u\{([0-9a-f]+)\}|&#x([0-9a-f]+);|&#(\d+);|U\+([0-9a-f]{4,6})/gi, (_, a, b, c, d) => String.fromCodePoint(a || b || d ? parseInt(a || b || d, 16) : +c)).replace(/\\u([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
      const H = (n: number, p = 4) => n.toString(16).toUpperCase().padStart(p, "0");
      return [...s].map((c) => {
        const n = c.codePointAt(0)!;
        if (!i.all && n < 128) return c;
        return i.style === "\\u{X}" ? `\\u{${H(n, 1)}}` : i.style === "&#xX;" ? `&#x${H(n, 1)};` : i.style === "U+X" ? `U+${H(n)}` : Array.from({ length: c.length }, (_, k) => `\\u${H(c.charCodeAt(k))}`).join("");
      }).join("");
    },
    tests: [[{ text: "café 😀" }, "caf\\u00E9 \\uD83D\\uDE00"], [{ text: "caf\\u00e9 &#x1F600; U+0021", mode: "Unescape" }, "café 😀 !"], [{ text: "A", all: true, style: "\\u{X}" }, "\\u{41}"]],
  }),
  T({
    id: "text-to-unicode", name: "Text To Unicode", summary: "Convert text to HTML numeric character references (&#…;) and back.", group: "encode",
    in: [{ name: "text", kind: "long" }, { name: "mode", kind: "choice", options: ["Encode", "Decode"], value: "Encode" }],
    run: (i) => (i.mode === "Decode" ? String(i.text ?? "").replace(/&#(x?)([0-9a-f]+);/gi, (_, x, n) => String.fromCodePoint(parseInt(n, x ? 16 : 10))) : cps(String(i.text ?? "")).map((c) => `&#${c};`).join("")),
    tests: [[{ text: "hi😀" }, "&#104;&#105;&#128512;"], [{ text: "&#104;&#x69;!", mode: "Decode" }, "hi!"]],
  }),
  S("unicode-inspector", "Unicode Character Inspector", "Every character's code point, category and UTF-8 / UTF-16 encodings.", "encode", (s) =>
    [...s].map((c) => { const n = c.codePointAt(0)!; return { char: c, codePoint: `U+${n.toString(16).toUpperCase().padStart(4, "0")}`, decimal: n, category: category(c), utf8: hex(utf8(c)).toUpperCase().replace(/(..)(?!$)/g, "$1 "), utf16: Array.from({ length: c.length }, (_, k) => c.charCodeAt(k).toString(16).toUpperCase().padStart(4, "0")).join(" "), html: `&#${n};` }; }), [
    ["é", [{ char: "é", codePoint: "U+00E9", decimal: 233, category: "Lowercase letter", utf8: "C3 A9", utf16: "00E9", html: "&#233;" }]],
    ["😀 ", [{ char: "😀", codePoint: "U+1F600", decimal: 128512, category: "Other symbol", utf8: "F0 9F 98 80", utf16: "D83D DE00", html: "&#128512;" }, { char: " ", codePoint: "U+0020", decimal: 32, category: "Space separator", utf8: "20", utf16: "0020", html: "&#32;" }]],
  ]),
];
