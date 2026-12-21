import { UserError } from "@utopia/util/say";
import { hex, str, unb64, utf8, type Tool } from "./kit";
import { rng } from "./image-core";
import { decode, encode, FORMATS, mk, OUTS } from "./chef-g-p-lib";
import PB from "cyberchef/src/core/lib/Protobuf.mjs";
import { chef } from "./cc";
import jsonata from "jsonata";
import { jsonPath } from "./dataJson";

// JSON tools: beautify, CSV, JSONPath, jq, JSONata, mock data, PHP serialization, Protocol Buffers.

type V = any;
const parseJson = (s: unknown) => { try { return JSON.parse(String(s ?? "")); } catch (e) { throw new UserError("Invalid JSON: {a0}", { a0: (e as Error).message }); } };

// ---------- JSON reformatting that keeps number text and duplicate keys ----------
type J = { t: "o"; e: [string, J][] } | { t: "a"; e: J[] } | { t: "v"; raw: string };
function parseRaw(s: string): J {
  let i = 0;
  const ws = () => { while (/\s/.test(s[i] ?? "")) i++; };
  const err = (): never => { throw new UserError("Invalid JSON at position {a0}", { a0: i }); };
  const strTok = () => { const m = s.slice(i).match(/^"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/) ?? err(); i += m[0].length; return m[0]; };
  const val = (): J => {
    ws();
    if (s[i] === "{") { i++; const e: [string, J][] = []; ws(); if (s[i] === "}") { i++; return { t: "o", e }; } for (;;) { ws(); const k = strTok(); ws(); if (s[i++] !== ":") err(); e.push([k, val()]); ws(); if (s[i] === ",") { i++; continue; } if (s[i++] === "}") return { t: "o", e }; err(); } }
    if (s[i] === "[") { i++; const e: J[] = []; ws(); if (s[i] === "]") { i++; return { t: "a", e }; } for (;;) { e.push(val()); ws(); if (s[i] === ",") { i++; continue; } if (s[i++] === "]") return { t: "a", e }; err(); } }
    if (s[i] === '"') return { t: "v", raw: strTok() };
    const m = s.slice(i).match(/^(-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/) ?? err();
    i += m[0].length; return { t: "v", raw: m[0] };
  };
  const v = val(); ws();
  if (i < s.length) err();
  return v;
}
function emitRaw(j: J, ind: string, sort: boolean, depth = 0): string {
  if (j.t === "v") return j.raw;
  const pad = ind ? "\n" + ind.repeat(depth + 1) : "", end = ind ? "\n" + ind.repeat(depth) : "", sep = ind ? ": " : ":";
  if (j.t === "a") return j.e.length ? `[${j.e.map((x) => pad + emitRaw(x, ind, sort, depth + 1)).join(",")}${end}]` : "[]";
  const e = sort ? [...j.e].sort((a, b) => (JSON.parse(a[0]) < JSON.parse(b[0]) ? -1 : JSON.parse(a[0]) > JSON.parse(b[0]) ? 1 : 0)) : j.e;
  return e.length ? `{${e.map(([k, v]) => pad + k + sep + emitRaw(v, ind, sort, depth + 1)).join(",")}${end}}` : "{}";
}

// ---------- CSV ----------
const flatten = (v: V, pre = "", out: Record<string, V> = {}) => {
  if (v && typeof v === "object" && (Array.isArray(v) ? v.length : Object.keys(v).length)) for (const [k, x] of Object.entries(v)) flatten(x, pre ? `${pre}.${k}` : k, out);
  else out[pre] = v;
  return out;
};
const cell = (v: V, d: string) => { const s = v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v); return /["\r\n]/.test(s) || s.includes(d) ? `"${s.replace(/"/g, '""')}"` : s; };

// ---------- mock data ----------
const FIRST = "James Mary Robert Patricia John Jennifer Michael Linda David Elizabeth William Barbara Richard Susan Joseph Jessica Thomas Sarah Charles Karen Priya Wei Aisha Mateo Yuki Olga Kwame Sofia Ahmed Lucia".split(" ");
const LAST = "Smith Johnson Williams Brown Jones Garcia Miller Davis Rodriguez Martinez Hernandez Lopez Wilson Anderson Thomas Taylor Moore Jackson Martin Lee Patel Chen Okafor Rossi Tanaka Ivanova Mensah Silva Khan Novak".split(" ");
const CITY = "London Paris Tokyo New York Lagos Mumbai Sydney Toronto Berlin Madrid Seoul Cairo Lima Oslo Nairobi Dublin Austin Kyoto Lisbon Prague".split(/ (?=[A-Z])/);
const COUNTRY = "United Kingdom,France,Japan,United States,Nigeria,India,Australia,Canada,Germany,Spain,South Korea,Egypt,Peru,Norway,Kenya,Ireland,Brazil,Portugal,Czechia,Mexico".split(",");
const WORDS = "lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo consequat".split(" ");
const COMPANY = "Acme,Globex,Initech,Umbrella,Stark,Wayne,Hooli,Vandelay,Wonka,Cyberdyne,Soylent,Tyrell".split(",");
const MOCK_TEMPLATE = '{\n  "id": "{{index}}",\n  "name": "{{name}}",\n  "email": "{{email}}",\n  "age": "{{int 18 80}}",\n  "active": "{{bool}}",\n  "city": "{{city}}",\n  "joined": "{{date 2015-01-01 2025-12-31}}"\n}';
function mockGen(seed: number) {
  const r = rng(seed), int = (a: number, b: number) => a + Math.floor(r() * (b - a + 1)), pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const words = (n: number) => Array.from({ length: n }, () => pick(WORDS)).join(" ");
  const sentence = () => { const s = words(int(6, 12)); return s[0].toUpperCase() + s.slice(1) + "."; };
  return (token: string, index: number, ctx: Record<string, string>): V => {
    const [name, ...a] = token.trim().split(/\s+/);
    switch (name) {
      case "index": return index;
      case "uuid": { const h = Array.from({ length: 16 }, () => int(0, 255)); h[6] = (h[6] & 15) | 64; h[8] = (h[8] & 63) | 128; const x = hex(Uint8Array.from(h)); return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`; }
      case "firstName": return (ctx.first = pick(FIRST));
      case "lastName": return (ctx.last = pick(LAST));
      case "name": ctx.first = pick(FIRST); ctx.last = pick(LAST); return `${ctx.first} ${ctx.last}`;
      case "email": return `${(ctx.first ?? pick(FIRST)).toLowerCase()}.${(ctx.last ?? pick(LAST)).toLowerCase()}${int(1, 99)}@example.${pick(["com", "org", "net"])}`;
      case "username": return `${pick(FIRST).toLowerCase()}${pick(["_", ".", ""])}${pick(WORDS)}${int(1, 999)}`;
      case "int": return int(+(a[0] ?? 0), +(a[1] ?? 100));
      case "float": { const d = +(a[2] ?? 2); return +(+(a[0] ?? 0) + r() * (+(a[1] ?? 1) - +(a[0] ?? 0))).toFixed(d); }
      case "bool": return r() < 0.5;
      case "date": { const from = Date.parse(a[0] ?? "2000-01-01"), to = Date.parse(a[1] ?? "2030-12-31"); return new Date(from + Math.floor(r() * (to - from) / 864e5) * 864e5).toISOString().slice(0, 10); }
      case "datetime": { const from = Date.parse(a[0] ?? "2000-01-01"), to = Date.parse(a[1] ?? "2030-12-31"); return new Date(from + Math.floor(r() * (to - from) / 1000) * 1000).toISOString(); }
      case "word": return pick(WORDS);
      case "words": return words(+(a[0] ?? 3));
      case "sentence": return sentence();
      case "paragraph": return Array.from({ length: int(3, 6) }, sentence).join(" ");
      case "city": return pick(CITY);
      case "country": return pick(COUNTRY);
      case "company": return `${pick(COMPANY)} ${pick(["Inc", "Ltd", "LLC", "Group", "Labs"])}`;
      case "phone": return `+1-${int(201, 989)}-555-${String(int(0, 9999)).padStart(4, "0")}`;
      case "color": return "#" + hex(Uint8Array.from({ length: 3 }, () => int(0, 255)));
      case "url": return `https://${pick(COMPANY).toLowerCase()}.example.com/${pick(WORDS)}`;
      case "ip": return Array.from({ length: 4 }, () => int(1, 254)).join(".");
      case "oneOf": return pick(a.join(" ").split("|"));
      default: throw new UserError("{m}", { m: `Unknown placeholder {{${name}}}` });
    }
  };
}
function mock(template: V, count: number, seed: number) {
  const gen = mockGen(seed);
  const fill = (v: V, i: number, ctx: Record<string, string>): V => {
    if (typeof v === "string") { const whole = v.match(/^\{\{([^}]+)\}\}$/); return whole ? gen(whole[1], i, ctx) : v.replace(/\{\{([^}]+)\}\}/g, (_, t: string) => String(gen(t, i, ctx))); }
    if (Array.isArray(v)) return v.map((x) => fill(x, i, ctx));
    if (v && typeof v === "object") { const o: Record<string, V> = {}; for (const [k, x] of Object.entries(v)) o[k] = fill(x, i, ctx); return o; }
    return v;
  };
  return Array.from({ length: count }, (_, i) => fill(template, i + 1, {}));
}

// ---------- PHP serialization ----------
function phpUnserialize(b: Uint8Array): V {
  let i = 0;
  const err = (m = "Malformed data"): never => { throw new UserError("{a0} at byte {a1}", { a0: m, a1: i }); };
  const until = (c: string) => { const j = b.indexOf(c.charCodeAt(0), i); if (j < 0) err(`Expected "${c}"`); const s = str(b.subarray(i, j)); i = j + 1; return s; };
  const expect = (c: string) => { if (b[i++] !== c.charCodeAt(0)) err(`Expected "${c}"`); };
  const strBody = () => { const n = +until(":"); expect('"'); const s = str(b.subarray(i, i + n)); i += n; expect('"'); return s; };
  const clean = (k: V) => (typeof k === "string" ? k.replace(/^\u0000(\*|[^\u0000]+)\u0000/, "") : k);
  const entries = (n: number) => { expect("{"); const e: [V, V][] = []; for (let k = 0; k < n; k++) e.push([val(), val()]); expect("}"); return e; };
  const val = (): V => {
    const t = String.fromCharCode(b[i]); i += 2;
    switch (t) {
      case "N": i--; expect(";"); return null;
      case "b": return until(";") === "1";
      case "i": return Number(until(";"));
      case "d": { const s = until(";"); return s === "INF" ? Infinity : s === "-INF" ? -Infinity : s === "NAN" ? NaN : Number(s); }
      case "s": { const s = strBody(); expect(";"); return s; }
      case "E": { const s = strBody(); expect(";"); return s; }
      case "r": case "R": return `(reference to value #${until(";")})`;
      case "a": { const e = entries(+until(":")); return e.every(([k], j) => k === j) ? e.map(([, v]) => v) : Object.fromEntries(e.map(([k, v]) => [String(k), v])); }
      case "O": { const cls = strBody(); expect(":"); const e = entries(+until(":")); return { __class: cls, ...Object.fromEntries(e.map(([k, v]) => [clean(k), v])) }; }
      case "C": { const cls = strBody(); expect(":"); const n = +until(":"); expect("{"); const data = str(b.subarray(i, i + n)); i += n; expect("}"); return { __class: cls, __serialized: data }; }
      default: return err(`Unknown type "${t}"`);
    }
  };
  const v = val();
  if (i < b.length) err("Trailing data");
  return v;
}
function phpSerialize(v: V, objAsClass: boolean): string {
  const s = (x: string) => `s:${utf8(x).length}:"${x}";`;
  const key = (k: string) => (/^(0|-?[1-9]\d*)$/.test(k) && Math.abs(+k) <= Number.MAX_SAFE_INTEGER ? `i:${k};` : s(k));
  if (v === null || v === undefined) return "N;";
  if (typeof v === "boolean") return `b:${v ? 1 : 0};`;
  if (typeof v === "number") return Number.isInteger(v) && Math.abs(v) <= Number.MAX_SAFE_INTEGER ? `i:${v};` : `d:${isNaN(v) ? "NAN" : v === Infinity ? "INF" : v === -Infinity ? "-INF" : String(v).replace("e+", "E+").replace("e-", "E-")};`;
  if (typeof v === "string") return s(v);
  if (Array.isArray(v)) return `a:${v.length}:{${v.map((x, i) => `i:${i};${phpSerialize(x, objAsClass)}`).join("")}}`;
  const e = Object.entries(v).filter(([k]) => !(objAsClass && k === "__class"));
  const body = e.map(([k, x]) => (objAsClass ? s(k) : key(k)) + phpSerialize(x, objAsClass)).join("");
  return objAsClass ? `O:${utf8(String(v.__class ?? "stdClass")).length}:"${v.__class ?? "stdClass"}":${e.length}:{${body}}` : `a:${e.length}:{${body}}`;
}

// ---------- Protocol Buffers: CyberChef's schemaless decoder, protobufjs (through CyberChef's Protobuf lib) for schemas ----------
const pbType = (schema: unknown, name: unknown) => {
  PB.updateProtoRoot(String(schema));
  const n = String(name ?? "").trim() || PB.mainMessageName;
  if (!n) throw new UserError("No message definitions found in the .proto schema");
  return PB.parsedProto.root.lookupType(n);
};
// 64-bit integers: exact (a number when safe, else a decimal string), not rounded through Number.
const num = (n: bigint) => (n >= BigInt(Number.MIN_SAFE_INTEGER) && n <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(n) : n.toString());
/** CyberChef's schemaless decoder, its varint / fixed64 readers swapped for BigInt ones for the (synchronous) call. */
const schemaless = (b: Uint8Array) => {
  const P = PB.prototype, [v0, u0] = [P._varInt, P._uint64];
  P._varInt = function (this: { data: Uint8Array; offset: number; LENGTH: number }) { let r = 0n, s = 0n, x; do { if (this.offset >= this.LENGTH) throw new UserError("Exhausted Buffer"); x = this.data[this.offset++]; r |= BigInt(x & 127) << s; s += 7n; } while (x & 128); return num(BigInt.asUintN(64, r)); };
  P._uint64 = function (this: { data: Uint8Array; offset: number; LENGTH: number }) { if (this.offset + 8 > this.LENGTH) throw new UserError("Exhausted Buffer"); let r = 0n; for (let k = 7; k >= 0; k--) r = (r << 8n) | BigInt(this.data[this.offset + k]); this.offset += 8; return num(r); };
  try { return PB.decode(Array.from(b), ["", false, false]); } finally { [P._varInt, P._uint64] = [v0, u0]; }
};
const LONGS = new Set(["int64", "uint64", "sint64", "fixed64", "sfixed64"]);
type PbType = { fieldsArray: { name: string; type: string; map?: boolean; resolvedType?: unknown }[] };
/** protobufjs gives longs as strings: numbers again when safe, nested messages and maps too. */
function longs(T: PbType, o: Record<string, unknown>) {
  for (const f of T.fieldsArray) {
    if (!(f.name in o)) continue;
    const one = (v: unknown): unknown => (LONGS.has(f.type) ? num(BigInt(v as string)) : f.resolvedType && (f.resolvedType as PbType).fieldsArray && v && typeof v === "object" ? longs(f.resolvedType as PbType, v as Record<string, unknown>) : v);
    const v = o[f.name];
    o[f.name] = Array.isArray(v) ? v.map(one) : f.map ? Object.fromEntries(Object.entries(v as object).map(([k, x]) => [k, one(x)])) : one(v);
  }
  return o;
}
async function pbDecode(b: Uint8Array, schema: unknown, name: unknown) {
  const T = pbType(schema, name), raw = schemaless(b), o = longs(T, T.toObject(T.decode(b), { bytes: String, longs: String, enums: String }));
  return { ...Object.fromEntries(Object.entries(raw).filter(([k]) => !T.fieldsById[k])), ...o };
}
const pbEncode = (obj: V, schema: unknown, name: unknown): Uint8Array => { const T = pbType(schema, name); return T.encode(T.fromObject(obj)).finish(); };

// ---------- fixtures ----------
const STORE = { store: { book: [{ category: "reference", author: "Nigel Rees", title: "Sayings of the Century", price: 8.95 }, { category: "fiction", author: "Evelyn Waugh", title: "Sword of Honour", price: 12.99 }, { category: "fiction", author: "Herman Melville", title: "Moby Dick", isbn: "0-553-21311-3", price: 8.99 }, { category: "fiction", author: "J. R. R. Tolkien", title: "The Lord of the Rings", isbn: "0-395-19395-8", price: 22.99 }], bicycle: { color: "red", price: 19.95 } } };
const STORE_JSON = JSON.stringify(STORE);
const INVOICE = JSON.stringify({ Account: { "Account Name": "Firefly", Order: [{ OrderID: "order103", Product: [{ "Product Name": "Bowler Hat", Price: 34.45, Quantity: 2 }, { "Product Name": "Trilby hat", Price: 21.67, Quantity: 1 }] }, { OrderID: "order104", Product: [{ "Product Name": "Bowler Hat", Price: 34.45, Quantity: 4 }, { "Product Name": "Cloak", Price: 107.99, Quantity: 1 }] }] } });
const PROTO = 'syntax = "proto3";\nmessage Test1 { int32 a = 1; }\nmessage Test2 { string b = 2; }\nmessage Test3 { Test1 c = 3; }\nmessage Test4 { repeated int32 d = 4; }';
const PROTO64 = 'syntax = "proto3";\nmessage L { int64 a = 1; int64 b = 2; fixed64 c = 3; uint64 d = 4; }';
const PROTO2 = 'syntax = "proto3";\nmessage Person {\n  string name = 1;\n  sint32 delta = 2;\n  repeated string tags = 3;\n  Kind kind = 4;\n  map<string, int32> scores = 5;\n  double ratio = 6;\n  bytes blob = 7;\n  enum Kind { UNKNOWN = 0; ADMIN = 1; USER = 2; }\n}';

const outFmt = { name: "outputFormat", label: "Output format", kind: "choice" as const, options: OUTS.filter((o) => o !== "UTF-8"), value: "Hex" };

export const tools: Tool[] = [
  mk({
    id: "jsonbeautify", name: "JSON Beautify", summary: "Pretty-print JSON with your choice of indent, optionally sorting keys; numbers keep their exact text.", group: "data",
    in: [{ name: "json", kind: "long" }, { name: "indent", kind: "choice", options: ["2 spaces", "4 spaces", "Tab", "Minify"], value: "2 spaces" }, { name: "sortKeys", label: "Sort keys", kind: "bool", value: false }],
    run: (i) => emitRaw(parseRaw(String(i.json ?? "").trim()), ({ "2 spaces": "  ", "4 spaces": "    ", Tab: "\t", Minify: "" } as Record<string, string>)[String(i.indent)], !!i.sortKeys),
    tests: [[{ json: '{"b":[1,{"c":12345678901234567890}],"a":{}}', sortKeys: true }, '{\n  "a": {},\n  "b": [\n    1,\n    {\n      "c": 12345678901234567890\n    }\n  ]\n}'], [{ json: ' [ 1 , "x" ] ', indent: "Minify" }, '[1,"x"]'], [{ json: '{"a":[]}', indent: "Tab" }, '{\n\t"a": []\n}']],
  }),
  mk({
    id: "jsonto-csv", name: "JSON to CSV", summary: "Turn an array of JSON objects (or arrays) into CSV, with a header row from all keys.", group: "data",
    in: [{ name: "json", kind: "long" }, { name: "delimiter", value: "," }, { name: "rowDelimiter", label: "Row delimiter", kind: "choice", options: ["\\n", "\\r\\n"], value: "\\n" }, { name: "flatten", label: "Flatten nested objects (a.b)", kind: "bool", value: false }],
    run: (i) => {
      const d = String(i.delimiter || ","), nl = i.rowDelimiter === "\\r\\n" ? "\r\n" : "\n";
      let data = parseJson(i.json);
      if (!Array.isArray(data)) data = [data];
      if (data.every(Array.isArray)) return data.map((r: V[]) => r.map((c) => cell(c, d)).join(d)).join(nl);
      const rows = data.map((r: V) => (r && typeof r === "object" ? (i.flatten ? flatten(r) : r) : { value: r }));
      const keys: string[] = [];
      for (const r of rows) for (const k of Object.keys(r)) if (!keys.includes(k)) keys.push(k);
      return [keys.map((k) => cell(k, d)).join(d), ...rows.map((r: V) => keys.map((k) => cell(r[k], d)).join(d))].join(nl);
    },
    tests: [[{ json: '[{"a":1,"b":"x,y"},{"a":2,"c":true,"b":"say \\"hi\\""}]' }, 'a,b,c\n1,"x,y",\n2,"say ""hi""",true'], [{ json: '[{"u":{"n":"Al","tags":["x"]}}]', flatten: true }, "u.n,u.tags.0\nAl,x"], [{ json: "[[1,2],[3,null]]", delimiter: ";" }, "1;2\n3;"]],
  }),
  mk({
    id: "jpath-expression", name: "JSONPath Expression", summary: "Query JSON with JSONPath ($.store.book[?(@.price < 10)].title) and get the matches.", group: "data",
    in: [{ name: "json", kind: "long" }, { name: "path", label: "JSONPath", value: "$..*" }],
    run: (i) => { const p = String(i.path).trim(); return JSON.stringify(jsonPath(parseJson(i.json), p.startsWith("$") ? p : `$${/^[.[]/.test(p) ? "" : "."}${p}`).map((h) => h.value), null, 2); },
    tests: [
      [{ json: STORE_JSON, path: "$.store.book[*].author" }, '[\n  "Nigel Rees",\n  "Evelyn Waugh",\n  "Herman Melville",\n  "J. R. R. Tolkien"\n]'],
      [{ json: STORE_JSON, path: "$..book[?(@.price<10)].title" }, (o) => JSON.stringify(JSON.parse(String(o))) === '["Sayings of the Century","Moby Dick"]'],
      [{ json: STORE_JSON, path: "$..book[?(@.isbn)].title" }, (o) => JSON.stringify(JSON.parse(String(o))) === '["Moby Dick","The Lord of the Rings"]'],
      [{ json: STORE_JSON, path: "$..book[-1:].title" }, (o) => JSON.stringify(JSON.parse(String(o))) === '["The Lord of the Rings"]'],
      [{ json: STORE_JSON, path: "$.store..price" }, (o) => JSON.stringify(JSON.parse(String(o))) === "[8.95,12.99,8.99,22.99,19.95]"],
      [{ json: STORE_JSON, path: "$..book[?(@.author =~ /tolkien/i || @.category == 'reference')]['title','price']" }, (o) => JSON.stringify(JSON.parse(String(o))) === '["Sayings of the Century",8.95,"The Lord of the Rings",22.99]'],
      [{ json: "[0,1,2,3,4,5]", path: "$[::-2]" }, (o) => JSON.stringify(JSON.parse(String(o))) === "[5,3,1]"],
    ],
  }),
  mk({
    id: "jq", name: "jq", summary: "Run a jq program on JSON: filters, pipes, map/select, paths, assignment, regex, reduce and user functions.", group: "data",
    in: [{ name: "json", kind: "long" }, { name: "program", label: "jq program", kind: "long", value: "." }, { name: "raw", label: "Raw string output (-r)", kind: "bool", value: false }, { name: "compact", label: "Compact output (-c)", kind: "bool", value: false }],
    run: async (i) => {
      parseJson(i.json);
      (Uint8Array as any).fromBase64 ??= unb64; // jq-wasm/inline decodes its wasm with this (missing on Android WebView)
      const r = await (await import("jq-wasm/inline")).raw(String(i.json), String(i.program || "."), [...(i.raw ? ["-r"] : []), ...(i.compact ? ["-c"] : [])]);
      if (r.exitCode) throw new UserError("{m}", { m: r.stderr.trim() || `jq exited with ${r.exitCode}` });
      return r.stdout;
    },
    tests: [
      [{ json: STORE_JSON, program: '[.store.book[] | select(.price < 10) | .title]', compact: true }, '["Sayings of the Century","Moby Dick"]'],
      [{ json: STORE_JSON, program: '.store.book | map(.price) | add | . * 100 | round', }, "5392"],
      [{ json: '[{"n":"a","v":2},{"n":"b","v":1},{"n":"a","v":5}]', program: 'group_by(.n) | map({(.[0].n): (map(.v) | add)}) | add', compact: true }, '{"a":7,"b":1}'],
      [{ json: '{"user":"ann","tags":["x","y"]}', program: '"\\(.user) has \\(.tags | length) tags: \\(.tags | join(", "))"', raw: true }, "ann has 2 tags: x, y"],
      [{ json: '{"a":{"b":1},"c":[1,2,3]}', program: "del(.c[0]) | .a.b += 10 | paths(type == \"number\")", compact: true }, '["a","b"]\n["c",0]\n["c",1]'],
      [{ json: "null", program: "def fib: if . < 2 then . else (. - 1 | fib) + (. - 2 | fib) end; [range(10) | fib]", compact: true }, "[0,1,1,2,3,5,8,13,21,34]"],
      [{ json: '"test 123 abc 45"', program: '[scan("\\\\d+") | tonumber], (gsub("(?<d>\\\\d+)"; "<\\(.d)>"))', compact: true }, '[123,45]\n"test <123> abc <45>"'],
      [{ json: "{}", program: ".a.b" }, "null"],
    ],
  }),
  mk({
    id: "jsonata", name: "JSONata", summary: "Query and transform JSON with JSONata expressions: paths, predicates, grouping, ordering, functions and lambdas.", group: "data",
    in: [{ name: "json", kind: "long" }, { name: "expression", kind: "long", value: "$" }],
    run: async (i) => {
      const r = await jsonata(String(i.expression || "$")).evaluate(parseJson(i.json));
      const fn = (x: V) => typeof x === "function" || !!x?._jsonata_lambda || !!x?._jsonata_function;
      const num = (x: V) => (typeof x === "number" && !Number.isInteger(x) ? Number(x.toPrecision(15)) : x);
      return (typeof r === "string" ? r : r === undefined || fn(r) ? "" : JSON.stringify(num(r), (_, x) => (fn(x) ? "" : num(x)), 2)) || "(no match)";
    },
    tests: [
      [{ json: INVOICE, expression: "$sum(Account.Order.Product.(Price * Quantity))" }, "336.36"],
      [{ json: INVOICE, expression: "Account.Order.Product{`Product Name`: $sum($.(Price * Quantity))}" }, '{\n  "Bowler Hat": 206.7,\n  "Trilby hat": 21.67,\n  "Cloak": 107.99\n}'],
      [{ json: INVOICE, expression: "Account.Order.Product[Price > 30]^(>Price).`Product Name`" }, '[\n  "Cloak",\n  "Bowler Hat",\n  "Bowler Hat"\n]'],
      [{ json: INVOICE, expression: "Account.Order[0].Product.$uppercase(`Product Name`) ~> $join(' / ')" }, "BOWLER HAT / TRILBY HAT"],
      [{ json: "{}", expression: "($sq := function($x){ $x * $x }; $map([1..4], $sq) ~> $filter(function($v){ $v > 4 }))" }, "[\n  9,\n  16\n]"],
      [{ json: INVOICE, expression: "Account.Missing" }, "(no match)"],
    ],
  }),
  mk({
    id: "mock-json", name: "Mock JSON Generator", summary: "Generate realistic fake JSON records from a template with {{placeholders}} (names, emails, numbers, dates…); repeatable with a seed.", group: "data",
    in: [{ name: "template", kind: "long", value: MOCK_TEMPLATE }, { name: "count", kind: "number", value: 5 }, { name: "seed", label: "Seed (blank = random)" }],
    run: (i) => {
      const seed = i.seed !== undefined && String(i.seed).trim() !== "" ? Number.parseInt(hex(utf8(String(i.seed))).slice(0, 8), 16) : Math.floor(Math.random() * 2 ** 31);
      return JSON.stringify(mock(parseJson(i.template), Math.max(1, Math.min(10000, Number(i.count) || 1)), seed), null, 2);
    },
    tests: [
      [{ template: '{"n": "{{int 5 5}}", "ok": true, "label": "item-{{index}}", "pick": "{{oneOf red}}"}', count: 2 }, '[\n  {\n    "n": 5,\n    "ok": true,\n    "label": "item-1",\n    "pick": "red"\n  },\n  {\n    "n": 5,\n    "ok": true,\n    "label": "item-2",\n    "pick": "red"\n  }\n]'],
      [{ seed: "abc" }, (o) => { const a = JSON.parse(String(o)); return a.length === 5 && a.every((r: V, k: number) => r.id === k + 1 && /@example\./.test(r.email) && r.age >= 18 && r.age <= 80 && typeof r.active === "boolean" && /^20(1[5-9]|2\d)-\d\d-\d\d$/.test(r.joined)); }],  // error-ok: a regex test or fixed label, not an error message
      [{ template: '{"id":"{{uuid}}"}', count: 3, seed: "x" }, (o) => JSON.parse(String(o)).every((r: V) => /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(r.id))],
    ],
  }),
  mk({
    id: "phpserialize", name: "PHP Serialize", summary: "Convert JSON into PHP's serialize() format.", group: "data",
    in: [{ name: "json", kind: "long" }, { name: "objects", label: "Encode JSON objects as", kind: "choice", options: ["Associative arrays", "stdClass objects"], value: "Associative arrays" }],
    run: (i) => phpSerialize(parseJson(i.json), i.objects === "stdClass objects"),
    tests: [[{ json: '["hello",true,{"key":1.5,"7":null},"é"]' }, 'a:4:{i:0;s:5:"hello";i:1;b:1;i:2;a:2:{i:7;N;s:3:"key";d:1.5;}i:3;s:2:"é";}'], [{ json: '{"a":1}', objects: "stdClass objects" }, 'O:8:"stdClass":1:{s:1:"a";i:1;}']],
  }),
  mk({
    id: "phpdeserialize", name: "PHP Deserialize", summary: "Read PHP serialize() data (arrays, objects, strings, numbers) and show it as JSON.", group: "data",
    in: [{ name: "data", kind: "long" }],
    run: (i) => JSON.stringify(phpUnserialize(utf8(String(i.data ?? "").trim())), null, 2),
    tests: [
      [{ data: 'a:2:{i:0;s:5:"hello";i:1;a:1:{s:3:"key";b:1;}}' }, '[\n  "hello",\n  {\n    "key": true\n  }\n]'],
      [{ data: 'O:4:"User":3:{s:4:"name";s:4:"Zoë";s:6:"\u0000*\u0000age";i:30;s:8:"\u0000User\u0000pw";d:0.5;}' }, '{\n  "__class": "User",\n  "name": "Zoë",\n  "age": 30,\n  "pw": 0.5\n}'],
      [{ data: 'a:3:{i:5;d:INF;s:1:"k";N;i:6;E:11:"Suit:Hearts";}' }, '{\n  "5": null,\n  "6": "Suit:Hearts",\n  "k": null\n}'],
    ],
  }),
  mk({
    id: "protobuf-decode", name: "Protobuf Decode", summary: "Decode Protocol Buffers bytes to JSON, by field number or with field names and types from a .proto schema.", group: "data",
    in: [{ name: "input", kind: "long" }, { name: "inputFormat", label: "Input format", kind: "choice", options: FORMATS.filter((f) => f !== "UTF-8"), value: "Hex" }, { name: "schema", label: ".proto schema (optional)", kind: "long" }, { name: "message", label: "Message type (default: first)" }],
    run: async (i) => {
      const b = decode(i.input, String(i.inputFormat));
      return JSON.stringify(String(i.schema ?? "").trim() ? await pbDecode(b, i.schema, i.message) : schemaless(b), null, 2);
    },
    tests: [
      [{ input: "08 96 01" }, '{\n  "1": 150\n}'],
      [{ input: "1a03089601120774657374696e67" }, '{\n  "2": "testing",\n  "3": {\n    "1": 150\n  }\n}'],
      [{ input: "2206038e029ea705", schema: PROTO, message: "Test4" }, '{\n  "d": [\n    3,\n    270,\n    86942\n  ]\n}'],
      [{ input: "08ffffffffffffffff7f10ffffffffffffffffff0119ffffffffffffff7f" }, '{\n  "1": "9223372036854775807",\n  "2": "18446744073709551615",\n  "3": "9223372036854775807"\n}'],
      [{ input: "08ffffffffffffffff7f10ffffffffffffffffff0119ffffffffffffff7f2009", schema: PROTO64 }, '{\n  "a": "9223372036854775807",\n  "b": -1,\n  "c": "9223372036854775807",\n  "d": 9\n}'],
      [{ input: "0a0a08ffffffffffffffff7f", schema: 'syntax = "proto3";\nmessage W { V v = 1; }\nmessage V { int64 a = 1; }', message: "W" }, '{\n  "v": {\n    "a": "9223372036854775807"\n  }\n}'],
      [{ input: "0a03416e6e10031a01781a017920022a050a0161100a31000000000000e03f3a020102c00101", schema: PROTO2 }, (o) => JSON.stringify(JSON.parse(String(o))) === '{"24":1,"name":"Ann","delta":-2,"tags":["x","y"],"kind":"USER","scores":{"a":10},"ratio":0.5,"blob":"AQI="}'],
    ],
  }),
  mk({
    id: "protobuf-encode", name: "Protobuf Encode", summary: "Encode JSON as Protocol Buffers bytes using a .proto schema.", group: "data",
    in: [{ name: "json", kind: "long" }, { name: "schema", label: ".proto schema", kind: "long", value: PROTO }, { name: "message", label: "Message type (default: first)" }, outFmt],
    run: (i) => encode(pbEncode(parseJson(i.json), i.schema, i.message), String(i.outputFormat)),
    tests: [
      [{ json: '{"a":150}' }, "089601"], [{ json: '{"b":"testing"}', message: "Test2" }, "120774657374696e67"], [{ json: '{"c":{"a":150}}', message: "Test3" }, "1a03089601"],
      [{ json: '{"d":[3,270,86942]}', message: "Test4" }, "2206038e029ea705"], [{ json: '{"a":"9223372036854775807","b":"-1","c":"9223372036854775807","d":9}', schema: PROTO64 }, "08ffffffffffffffff7f10ffffffffffffffffff0119ffffffffffffff7f2009"], [{ json: '{"a":-1}' }, "08ffffffffffffffffff01"],
      [{ json: '{"name":"Ann","delta":-2,"tags":["x","y"],"kind":"USER","scores":{"a":10},"ratio":0.5,"blob":"AQI="}', schema: PROTO2 }, "0a03416e6e10031a01781a017920022a050a0161100a31000000000000e03f3a020102"],
    ],
  }),
];
