import { file, tool, type Tool } from "./kit";
import { withDefaults } from "./chef-a-f-lib";

// Developer and design helpers: code generators, converters, calculators and pictures of text.

// ---- ASCII table
const CTRL = "NUL SOH STX ETX EOT ENQ ACK BEL BS HT LF VT FF CR SO SI DLE DC1 DC2 DC3 DC4 NAK SYN ETB CAN EM SUB ESC FS GS RS US".split(" ");
const charName = (n: number) => (n < 32 ? CTRL[n] : n === 32 ? "SP" : n === 127 ? "DEL" : n >= 128 && n < 160 ? "(C1 control)" : n === 160 ? "NBSP" : String.fromCharCode(n));

// ---- banner font: 5 rows per glyph
const FONT: Record<string, string> = {
  A: " ## |#  #|####|#  #|#  #", B: "### |#  #|### |#  #|### ", C: " ###|#   |#   |#   | ###", D: "### |#  #|#  #|#  #|### ", E: "####|#   |### |#   |####", F: "####|#   |### |#   |#   ",
  G: " ###|#   |# ##|#  #| ###", H: "#  #|#  #|####|#  #|#  #", I: "###| # | # | # |###", J: "  ##|   #|   #|#  #| ## ", K: "#  #|# # |##  |# # |#  #", L: "#   |#   |#   |#   |####",
  M: "#   #|## ##|# # #|#   #|#   #", N: "#   #|##  #|# # #|#  ##|#   #", O: " ## |#  #|#  #|#  #| ## ", P: "### |#  #|### |#   |#   ", Q: " ## |#  #|#  #|# ##| ###", R: "### |#  #|### |# # |#  #",
  S: " ###|#   | ## |   #|### ", T: "#####|  #  |  #  |  #  |  #  ", U: "#  #|#  #|#  #|#  #| ## ", V: "#   #|#   #|#   #| # # |  #  ", W: "#   #|#   #|# # #|## ##|#   #", X: "#   #| # # |  #  | # # |#   #",
  Y: "#   #| # # |  #  |  #  |  #  ", Z: "####|   #|  # | #  |####", "0": " ## |# ##|#  #|## #| ## ", "1": " # |## | # | # |###", "2": "### |   #| ## |#   |####", "3": "### |   #| ## |   #|### ",
  "4": "#  #|#  #|####|   #|   #", "5": "####|#   |### |   #|### ", "6": " ## |#   |### |#  #| ## ", "7": "####|   #|  # | #  | #  ", "8": " ## |#  #| ## |#  #| ## ", "9": " ## |#  #| ###|   #| ## ",
  " ": "  |  |  |  |  ", "!": "#|#|#| |#", "?": "### |   #| ## |    | #  ", ".": " | | | |#", ",": "  |  |  | #|# ", "-": "   |   |###|   |   ", ":": " |#| |#| ", "'": "#|#| | | ",
  "+": "   | # |###| # |   ", "=": "   |###|   |###|   ", "/": "   #|  # | #  |#   |    ", "(": " #|# |# |# | #", ")": "# | #| #| #|# ", "#": " # # |#####| # # |#####| # # ", "_": "    |    |    |    |####",
};
function banner(text: string, ch: string, gap: number) {
  return text.split(/\r?\n/).map((line) => {
    const rows = ["", "", "", "", ""];
    [...line.toUpperCase()].forEach((c, k) => { const g = (FONT[c] ?? FONT["?"]).split("|"); g.forEach((r, j) => (rows[j] += (k ? " ".repeat(gap) : "") + r.replace(/#/g, ch))); });
    return rows.map((r) => r.replace(/\s+$/, "")).join("\n");
  }).join("\n\n");
}

// ---- HTTP request code generation
type Req = { method: string; url: string; headers: [string, string][]; body?: string; user?: string };
const headersOf = (s: string) => String(s ?? "").split(/\r?\n/).map((l) => l.match(/^\s*([^:]+?)\s*:\s*(.*?)\s*$/)).filter((m): m is RegExpMatchArray => !!m).map((m) => [m[1], m[2]] as [string, string]);
const q = (s: string) => JSON.stringify(s);
const jsonBody = (r: Req) => { if (r.body === undefined) return undefined; try { const ct = r.headers.find(([k]) => /^content-type$/i.test(k))?.[1] ?? ""; if (!ct || /json/i.test(ct)) return JSON.parse(r.body) as unknown; } catch { /* not JSON */ } return undefined; };
const indentJson = (v: unknown, pad: string) => JSON.stringify(v, null, 2).replace(/\n/g, "\n" + pad);
function toFetch(r: Req) {
  const json = jsonBody(r), opts: string[] = [];
  if (r.method !== "GET") opts.push(`  method: ${q(r.method)}`);
  const h = [...r.headers, ...(r.user !== undefined ? [["Authorization", `Basic ${btoa(r.user)}`] as [string, string]] : [])];
  if (h.length) opts.push(`  headers: {\n${h.map(([k, v]) => `    ${q(k)}: ${q(v)}`).join(",\n")}\n  }`);
  if (r.body !== undefined) opts.push(`  body: ${json !== undefined ? `JSON.stringify(${indentJson(json, "  ")})` : q(r.body)}`);
  return `const response = await fetch(${q(r.url)}${opts.length ? `, {\n${opts.join(",\n")}\n}` : ""});\nconst data = await response.${json !== undefined || h.some(([k, v]) => /^accept$/i.test(k) && /json/.test(v)) ? "json" : "text"}();\nconsole.log(data);`;
}
function toAxios(r: Req) {
  const json = jsonBody(r), opts = [`  method: ${q(r.method.toLowerCase())}`, `  url: ${q(r.url)}`];
  if (r.headers.length) opts.push(`  headers: {\n${r.headers.map(([k, v]) => `    ${q(k)}: ${q(v)}`).join(",\n")}\n  }`);
  if (r.user !== undefined) { const [u, ...p] = r.user.split(":"); opts.push(`  auth: { username: ${q(u)}, password: ${q(p.join(":"))} }`); }
  if (r.body !== undefined) opts.push(`  data: ${json !== undefined ? indentJson(json, "  ") : q(r.body)}`);
  return `import axios from "axios";\n\nconst response = await axios({\n${opts.join(",\n")}\n});\nconsole.log(response.data);`;
}
function toPython(r: Req) {
  const json = jsonBody(r), args = [q(r.url)], py = (v: unknown) => JSON.stringify(v, null, 4).replace(/\btrue\b/g, "True").replace(/\bfalse\b/g, "False").replace(/\bnull\b/g, "None");
  const h = r.headers.filter(([k]) => !(json !== undefined && /^content-type$/i.test(k)));
  let pre = "";
  if (h.length) { pre += `headers = {\n${h.map(([k, v]) => `    ${q(k)}: ${q(v)},`).join("\n")}\n}\n`; args.push("headers=headers"); }
  if (r.body !== undefined) { pre += json !== undefined ? `json_data = ${py(json)}\n` : `data = ${q(r.body)}\n`; args.push(json !== undefined ? "json=json_data" : "data=data"); }
  if (r.user !== undefined) { const [u, ...p] = r.user.split(":"); args.push(`auth=(${q(u)}, ${q(p.join(":"))})`); }
  return `import requests\n\n${pre}${pre ? "\n" : ""}response = requests.${r.method.toLowerCase()}(${args.join(", ")})\nprint(response.text)`;
}
/** Split a shell command into words (quotes, escapes, line continuations). */
function shellWords(s: string) {
  const out: string[] = [];
  let cur: string | undefined, i = 0;
  const t = s.replace(/\\\r?\n/g, " ");
  for (; i < t.length; i++) {
    const c = t[i];
    if (/\s/.test(c)) { if (cur !== undefined) out.push(cur); cur = undefined; }
    else if (c === "'") { const e = t.indexOf("'", i + 1); cur = (cur ?? "") + t.slice(i + 1, e < 0 ? t.length : e); i = e < 0 ? t.length : e; }
    else if (c === "\"") { let v = ""; for (i++; i < t.length && t[i] !== "\""; i++) v += t[i] === "\\" && /["\\$`]/.test(t[i + 1]) ? t[++i] : t[i]; cur = (cur ?? "") + v; }
    else if (c === "$" && t[i + 1] === "'") { let v = ""; for (i += 2; i < t.length && t[i] !== "'"; i++) v += t[i] === "\\" ? ({ n: "\n", t: "\t", r: "\r" } as Record<string, string>)[t[++i]] ?? t[i] : t[i]; cur = (cur ?? "") + v; }
    else if (c === "\\") cur = (cur ?? "") + (t[++i] ?? "");
    else cur = (cur ?? "") + c;
  }
  if (cur !== undefined) out.push(cur);
  return out;
}
function parseCurl(cmd: string): Req {
  const w = shellWords(cmd.trim());
  if (w[0] !== "curl") throw new Error("Paste a command that starts with curl");
  const r: Req = { method: "", url: "", headers: [] }, data: string[] = [];
  let get = false;
  for (let k = 1; k < w.length; k++) {
    const a = w[k], next = () => w[++k] ?? "";
    if (a === "-X" || a === "--request") r.method = next().toUpperCase();
    else if (a === "-H" || a === "--header") { const h = next(), c = h.indexOf(":"); if (c > 0) r.headers.push([h.slice(0, c).trim(), h.slice(c + 1).trim()]); }
    else if (/^(-d|--data|--data-raw|--data-binary|--data-ascii)$/.test(a)) data.push(next());
    else if (a === "--data-urlencode") { const v = next(), e = v.indexOf("="); data.push(e >= 0 ? `${v.slice(0, e)}=${encodeURIComponent(v.slice(e + 1))}` : encodeURIComponent(v)); }
    else if (a === "--json") { data.push(next()); r.headers.push(["Content-Type", "application/json"], ["Accept", "application/json"]); }
    else if (a === "-u" || a === "--user") r.user = next();
    else if (a === "-A" || a === "--user-agent") r.headers.push(["User-Agent", next()]);
    else if (a === "-e" || a === "--referer") r.headers.push(["Referer", next()]);
    else if (a === "-b" || a === "--cookie") r.headers.push(["Cookie", next()]);
    else if (a === "-G" || a === "--get") get = true;
    else if (a === "--url") r.url = next();
    else if (/^(-o|--output|-m|--max-time|--connect-timeout|-w|--write-out|--retry|-x|--proxy|-c|--cookie-jar)$/.test(a)) next();
    else if (a.startsWith("-")) continue; // flags without values: -s, -L, -k, -i, -v, --compressed …
    else if (!r.url) r.url = a;
  }
  if (!r.url) throw new Error("No URL in the curl command");
  if (data.length && get) r.url += (r.url.includes("?") ? "&" : "?") + data.join("&");
  else if (data.length) { r.body = data.join("&"); if (!r.headers.some(([k]) => /^content-type$/i.test(k))) { try { JSON.parse(r.body); r.headers.push(["Content-Type", "application/json"]); } catch { r.headers.push(["Content-Type", "application/x-www-form-urlencoded"]); } } }
  r.method ||= data.length && !get ? "POST" : "GET";
  return r;
}
const reqIn = [{ name: "method", kind: "choice" as const, options: ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"], value: "GET" }, { name: "url", value: "https://api.example.com/items" },
  { name: "headers", kind: "long" as const, hint: "One per line: Name: value" }, { name: "body", kind: "long" as const, hint: "JSON or text (blank = none)" }];
const reqOf = (i: Record<string, unknown>): Req => ({ method: String(i.method ?? "GET"), url: String(i.url ?? ""), headers: headersOf(String(i.headers ?? "")), body: String(i.body ?? "").trim() ? String(i.body) : undefined });

// ---- colours
function parseColor(s: string): [number, number, number, number] {
  const t = s.trim().toLowerCase(), NAMED: Record<string, string> = { black: "#000", white: "#fff", red: "#f00", lime: "#0f0", green: "#008000", blue: "#00f", yellow: "#ff0", cyan: "#0ff", aqua: "#0ff", magenta: "#f0f", fuchsia: "#f0f", gray: "#808080", grey: "#808080", silver: "#c0c0c0", maroon: "#800000", olive: "#808000", purple: "#800080", teal: "#008080", navy: "#000080", orange: "#ffa500", pink: "#ffc0cb", tomato: "#ff6347", gold: "#ffd700", rebeccapurple: "#663399", transparent: "#0000" };
  const h = (NAMED[t] ?? t).match(/^#?([0-9a-f]{3,8})$/);
  if (h && [3, 4, 6, 8].includes(h[1].length)) { const x = h[1].length < 5 ? [...h[1]].map((c) => c + c).join("") : h[1]; return [parseInt(x.slice(0, 2), 16), parseInt(x.slice(2, 4), 16), parseInt(x.slice(4, 6), 16), x.length === 8 ? parseInt(x.slice(6), 16) / 255 : 1]; }
  const m = t.match(/^(rgba?|hsla?|hsv|hwb|cmyk)\(([^)]*)\)$/);
  if (!m) throw new Error(`Can't read the colour "${s}" (try #ff8000, rgb(…), hsl(…), hsv(…), hwb(…) or cmyk(…))`);
  const v = m[2].split(/[\s,/]+/).filter(Boolean).map((x) => parseFloat(x)), a = v[m[1] === "cmyk" ? 4 : 3] ?? 1;
  if (m[1].startsWith("rgb")) return [v[0], v[1], v[2], a];
  if (m[1] === "cmyk") { const [c, mm, y, k] = v.map((x) => x / 100); return [255 * (1 - c) * (1 - k), 255 * (1 - mm) * (1 - k), 255 * (1 - y) * (1 - k), 1].map((x, i) => (i < 3 ? Math.round(x) : x)) as [number, number, number, number]; }
  const [hh, p1, p2] = [v[0], v[1] / 100, v[2] / 100];
  const f = (n: number, l: number, sat: number) => { const k = (n + hh / 30) % 12; return l - sat * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  const fromHsl = (sat: number, l: number) => [f(0, l, sat), f(8, l, sat), f(4, l, sat)].map((x) => Math.round(x * 255));
  if (m[1].startsWith("hsl")) return [...fromHsl(p1, p2), a] as [number, number, number, number];
  if (m[1] === "hsv") { const l = p2 * (1 - p1 / 2), sat = l === 0 || l === 1 ? 0 : (p2 - l) / Math.min(l, 1 - l); return [...fromHsl(sat, l), a] as [number, number, number, number]; }
  const sum = p1 + p2, [wh, bl] = sum > 1 ? [p1 / sum, p2 / sum] : [p1, p2], base = fromHsl(1, 0.5).map((x) => x / 255);
  return [...base.map((x) => Math.round((x * (1 - wh - bl) + wh) * 255)), a] as [number, number, number, number];
}
function colorFormats(s: string) {
  const [r, g, b, a] = parseColor(s), R = r / 255, G = g / 255, B = b / 255, max = Math.max(R, G, B), min = Math.min(R, G, B), d = max - min;
  const hue = d === 0 ? 0 : max === R ? 60 * (((G - B) / d) % 6) : max === G ? 60 * ((B - R) / d + 2) : 60 * ((R - G) / d + 4), H = Math.round((hue + 360) % 360);
  const L = (max + min) / 2, S = d === 0 ? 0 : d / (1 - Math.abs(2 * L - 1)), K = 1 - max, pc = (x: number) => `${Math.round(x * 100)}%`;
  const hx = (n: number) => Math.round(n).toString(16).padStart(2, "0"), alpha = a < 1 ? `, ${+a.toFixed(3)}` : "";
  return {
    hex: `#${hx(r)}${hx(g)}${hx(b)}${a < 1 ? hx(a * 255) : ""}`, rgb: `rgb${a < 1 ? "a" : ""}(${r}, ${g}, ${b}${alpha})`, hsl: `hsl${a < 1 ? "a" : ""}(${H}, ${pc(S)}, ${pc(L)}${alpha})`,
    hsv: `hsv(${H}, ${pc(max ? d / max : 0)}, ${pc(max)})`, hwb: `hwb(${H} ${pc(min)} ${pc(1 - max)})`, cmyk: K === 1 ? "cmyk(0%, 0%, 0%, 100%)" : `cmyk(${pc((1 - R - K) / (1 - K))}, ${pc((1 - G - K) / (1 - K))}, ${pc((1 - B - K) / (1 - K))}, ${pc(K)})`,
  };
}

// ---- cron
const MONTHS = "January February March April May June July August September October November December".split(" "), DAYS = "Sunday Monday Tuesday Wednesday Thursday Friday Saturday".split(" ");
function cronPart(f: string, unit: string, names?: string[], base = 0) {
  const nm = (x: string) => (names ? names[(+x - base + names.length) % names.length] ?? x : x);
  if (f === "*") return "";
  return f.split(",").map((p) => {
    const [range, step] = p.split("/"), [a, b] = range.split("-");
    if (step) return `every ${step} ${unit}s${range !== "*" ? ` from ${nm(a)}${b ? ` through ${nm(b)}` : ""}` : ""}`;
    return b ? `${nm(a)} through ${nm(b)}` : nm(a);
  }).join(", ");
}
function describeCron(expr: string) {
  const f = expr.trim().split(/\s+/);
  const special: Record<string, string> = { "@yearly": "0 0 1 1 *", "@annually": "0 0 1 1 *", "@monthly": "0 0 1 * *", "@weekly": "0 0 * * 0", "@daily": "0 0 * * *", "@midnight": "0 0 * * *", "@hourly": "0 * * * *" };
  if (f.length === 1 && special[f[0]]) return describeCron(special[f[0]]);
  if (f.length !== 5) throw new Error("A cron expression has 5 fields: minute hour day-of-month month day-of-week");
  const valid = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 7]];
  f.forEach((x, k) => { if (!/^(\*|\d+(-\d+)?)(\/\d+)?(,(\*|\d+(-\d+)?)(\/\d+)?)*$/.test(x) || (x.match(/\d+/g) ?? []).some((n, j, all) => (!x.includes("/") || j < all.length - 1) && (+n < valid[k][0] || +n > valid[k][1]))) throw new Error(`Field ${k + 1} ("${x}") is out of range`); });
  const [mi, h, dom, mon, dow] = f, two = (n: string) => n.padStart(2, "0");
  let time: string;
  if (/^\d+$/.test(mi) && /^\d+$/.test(h)) time = `At ${two(h)}:${two(mi)}`;
  else if (/^\d+$/.test(mi) && h === "*") time = `At minute ${mi} past every hour`;
  else if (mi === "*" && h === "*") time = "Every minute";
  else time = `At ${mi === "*" ? "every minute" : `minute ${cronPart(mi, "minute")}`}${h === "*" ? "" : ` past hour ${cronPart(h, "hour")}`}`;
  const parts = [time];
  if (dom !== "*") parts.push(`on day-of-month ${cronPart(dom, "day")}`);
  if (dow !== "*") parts.push(`${dom !== "*" ? "and " : ""}on ${cronPart(dow, "day", [...DAYS, "Sunday"])}`);
  if (mon !== "*") parts.push(`in ${cronPart(mon, "month", MONTHS, 1)}`);
  return parts.join(" ");
}

// ---- coordinates
const BASE32 = "0123456789bcdefghjkmnpqrstuvwxyz";
function geohashEncode(lat: number, lon: number, len: number) {
  let s = "", bit = 0, ch = 0, even = true;
  const la = [-90, 90], lo = [-180, 180];
  while (s.length < len) {
    const r = even ? lo : la, v = even ? lon : lat, mid = (r[0] + r[1]) / 2;
    if (v >= mid) (ch = (ch << 1) | 1), (r[0] = mid); else (ch <<= 1), (r[1] = mid);
    even = !even;
    if (++bit === 5) (s += BASE32[ch]), (bit = 0), (ch = 0);
  }
  return s;
}
function geohashDecode(h: string): [number, number] {
  const la = [-90, 90], lo = [-180, 180];
  let even = true;
  for (const c of h.toLowerCase()) { const v = BASE32.indexOf(c); if (v < 0) throw new Error(`"${c}" is not a geohash character`); for (let k = 4; k >= 0; k--) { const r = even ? lo : la; r[(v >> k) & 1 ? 0 : 1] = (r[0] + r[1]) / 2; even = !even; } }
  return [(la[0] + la[1]) / 2, (lo[0] + lo[1]) / 2];
}
function parseCoords(s: string): [number, number] {
  const t = s.trim();
  if (/^[0-9bcdefghjkmnpqrstuvwxyz]{1,12}$/i.test(t) && /[a-z]/i.test(t)) return geohashDecode(t);
  let halves = t.split(/[,;]/);
  if (halves.length !== 2) { const m = t.match(/^(.*?[NS])\s*(.*[EW].*)$/i); halves = m ? [m[1], m[2]] : []; }
  if (halves.length !== 2) { const n = t.match(/[-+]?\d+(?:\.\d+)?/g) ?? []; if (n.length % 2) throw new Error("Couldn't find a latitude and longitude"); halves = [n.slice(0, n.length / 2).join(" "), n.slice(n.length / 2).join(" ")]; }
  return [parseCoords1(halves[0]), parseCoords1(halves[1])];
}
function parseCoords1(s: string) {
  const n = (s.match(/[-+]?\d+(?:\.\d+)?/g) ?? []).map(Number), neg = /[SW]/i.test(s) || /^\s*-/.test(s);
  if (!n.length) throw new Error(`No number in "${s}"`);
  const v = Math.abs(n[0]) + (n[1] ?? 0) / 60 + (n[2] ?? 0) / 3600;
  return neg ? -v : v;
}
function formatCoord(v: number, latitude: boolean, fmt: string, dp: number) {
  const hem = latitude ? (v < 0 ? "S" : "N") : v < 0 ? "W" : "E", a = Math.abs(v), d = Math.floor(a), m = (a - d) * 60;
  const r = (x: number) => +x.toFixed(dp);
  if (fmt === "Degrees Minutes Seconds") { const mm = Math.floor(m); return `${d}° ${mm}' ${r((m - mm) * 60)}" ${hem}`; }
  if (fmt === "Degrees Decimal Minutes") return `${d}° ${r(m)}' ${hem}`;
  return String(r(v));
}

// ---- docker run → compose
function dockerToCompose(cmd: string) {
  const w = shellWords(cmd.trim()), i0 = w.findIndex((x) => x === "run");
  if (w[0] !== "docker" || i0 < 0) throw new Error("Paste a command that starts with docker run");
  const svc: Record<string, unknown> = {}, list = (k: string, v: string) => ((svc[k] as string[] | undefined) ?? (svc[k] = [] as string[]) as string[]).push(v);
  let k = i0 + 1;
  const withValue = /^(--name|-p|--publish|-v|--volume|-e|--env|--env-file|--restart|--network|--net|-w|--workdir|-u|--user|--entrypoint|-h|--hostname|-l|--label|--cap-add|--cap-drop|--add-host|--dns|--device|-m|--memory|--cpus|--mount|--expose|--log-driver|--platform|--pull|--shm-size|--tmpfs|--ulimit|--security-opt|--stop-signal|--health-cmd|--link)$/;
  for (; k < w.length; k++) {
    let a = w[k], v: string | undefined;
    if (!a.startsWith("-")) break;
    if (a.startsWith("--") && a.includes("=")) [a, v] = [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)];
    else if (/^-[a-zA-Z]{2,}$/.test(a) && !withValue.test(a)) { if (a.includes("t")) svc.tty = true; if (a.includes("i")) svc.stdin_open = true; continue; }
    if (withValue.test(a) && v === undefined) v = w[++k];
    switch (a) {
      case "--name": svc.container_name = v; break;
      case "-p": case "--publish": list("ports", v!); break;
      case "-v": case "--volume": list("volumes", v!); break;
      case "-e": case "--env": list("environment", v!); break;
      case "--env-file": list("env_file", v!); break;
      case "--restart": svc.restart = v; break;
      case "--network": case "--net": svc.network_mode = v; break;
      case "-w": case "--workdir": svc.working_dir = v; break;
      case "-u": case "--user": svc.user = v; break;
      case "--entrypoint": svc.entrypoint = v; break;
      case "-h": case "--hostname": svc.hostname = v; break;
      case "-l": case "--label": list("labels", v!); break;
      case "--cap-add": list("cap_add", v!); break;
      case "--cap-drop": list("cap_drop", v!); break;
      case "--add-host": list("extra_hosts", v!); break;
      case "--dns": list("dns", v!); break;
      case "--device": list("devices", v!); break;
      case "--expose": list("expose", v!); break;
      case "--link": list("links", v!); break;
      case "-m": case "--memory": svc.mem_limit = v; break;
      case "--cpus": svc.cpus = v; break;
      case "--platform": svc.platform = v; break;
      case "--shm-size": svc.shm_size = v; break;
      case "--privileged": svc.privileged = true; break;
      case "--init": svc.init = true; break;
      case "--read-only": svc.read_only = true; break;
      case "-t": case "--tty": svc.tty = true; break;
      case "-i": case "--interactive": svc.stdin_open = true; break;
      default: break; // -d, --rm and other run-only flags have no compose equivalent
    }
  }
  if (k >= w.length) throw new Error("No image name found");
  const image = w[k], command = w.slice(k + 1), name = String(svc.container_name ?? image.split("/").pop()!.split(":")[0]).replace(/[^\w.-]/g, "-");
  const y = (s: unknown) => { const t = String(s); return /^[\w./@:=-]+$/.test(t) && !/^(true|false|yes|no|on|off|null|[\d.:]+)$/i.test(t) ? t : JSON.stringify(t); }; // quote anything YAML could misread (e.g. 80:80)
  const lines = ["services:", `  ${name}:`, `    image: ${y(image)}`];
  for (const [key, v] of Object.entries(svc)) lines.push(Array.isArray(v) ? `    ${key}:\n${v.map((x) => `      - ${y(x)}`).join("\n")}` : `    ${key}: ${typeof v === "boolean" ? v : y(v)}`);
  if (command.length) lines.push(`    command: [${command.map((c) => JSON.stringify(c)).join(", ")}]`);
  return lines.join("\n");
}

// ---- emoji search (a compact, hand-picked table)
const EMOJI = `😀 grinning face smile happy;😃 smiley happy joy;😄 smile laugh happy;😁 beaming grin;😆 laughing satisfied;😅 sweat smile relief;🤣 rolling on the floor laughing rofl;😂 tears of joy laugh lol;🙂 slightly smiling;🙃 upside down silly;😉 wink;😊 blush smiling eyes;😇 innocent halo angel;🥰 smiling hearts love;😍 heart eyes love crush;🤩 star struck wow;😘 kiss blowing;😋 yum delicious tongue;😛 tongue out;😜 winking tongue crazy;🤪 zany crazy;🤑 money mouth rich;🤗 hug hugging;🤭 hand over mouth oops;🤫 shush quiet secret;🤔 thinking hmm;🤐 zipper mouth;😐 neutral meh;😑 expressionless;😶 no mouth silent;😏 smirk;😒 unamused;🙄 eye roll;😬 grimace awkward;😌 relieved calm;😔 pensive sad;😪 sleepy;😴 sleeping zzz;😷 mask sick;🤒 thermometer ill fever;🤢 nauseated sick;🤮 vomit;🥵 hot heat sweat;🥶 cold freezing;😵 dizzy;🤯 mind blown exploding head;🥳 party celebrate;😎 cool sunglasses;🤓 nerd geek;😕 confused;😟 worried;😮 open mouth surprised;😲 astonished shocked;😳 flushed embarrassed;🥺 pleading puppy eyes;😢 crying sad tear;😭 sobbing loud cry;😱 scream fear;😤 triumph huff angry;😡 pouting angry rage;🤬 cursing swearing;😈 smiling devil;💀 skull dead;💩 poo poop;🤡 clown;👻 ghost halloween;👽 alien;🤖 robot bot;😺 cat smiling;❤️ red heart love;🧡 orange heart;💛 yellow heart;💚 green heart;💙 blue heart;💜 purple heart;🖤 black heart;🤍 white heart;💔 broken heart;💕 two hearts love;💯 hundred points perfect;💥 collision boom;💫 dizzy star;💬 speech bubble chat;💤 zzz sleep;👋 wave hello bye hand;👌 ok hand;✌️ victory peace;🤞 fingers crossed luck;👍 thumbs up like yes;👎 thumbs down dislike no;👏 clapping applause;🙌 raising hands hooray;🙏 folded hands please thanks pray;💪 flexed biceps strong;👀 eyes look;🧠 brain smart;👶 baby;🧑 person;👨 man;👩 woman;🧓 older person;👮 police officer;👷 construction worker;🧑‍💻 technologist coder developer laptop;🎅 santa christmas;🐶 dog puppy;🐱 cat kitten;🐭 mouse;🦊 fox;🐻 bear;🐼 panda;🐨 koala;🐯 tiger;🦁 lion;🐮 cow;🐷 pig;🐸 frog;🐵 monkey;🐔 chicken;🐧 penguin;🐦 bird;🦄 unicorn magic;🐝 bee honey;🦋 butterfly;🐢 turtle slow;🐍 snake python;🐙 octopus;🐬 dolphin;🐳 whale;🦈 shark;🌸 cherry blossom flower;🌹 rose flower;🌻 sunflower;🌲 evergreen tree;🌴 palm tree beach;🍀 four leaf clover luck;🍁 maple leaf autumn;🍎 red apple fruit;🍊 orange tangerine fruit;🍋 lemon;🍌 banana;🍉 watermelon;🍇 grapes;🍓 strawberry;🍒 cherries;🍑 peach;🥑 avocado;🥕 carrot;🌽 corn;🌶️ hot pepper spicy chili;🍞 bread;🧀 cheese;🍔 hamburger burger;🍟 fries;🍕 pizza;🌮 taco;🍣 sushi;🍜 noodles ramen;🍪 cookie;🎂 birthday cake;🍰 cake slice;🍫 chocolate;🍿 popcorn movie;☕ coffee hot beverage tea;🍵 tea;🍺 beer;🍷 wine;🥂 cheers toast champagne;🌍 globe earth world;🗺️ map;🏠 house home;🏢 office building;🏥 hospital;🏫 school;⛪ church;🌋 volcano;🏖️ beach;🚗 car automobile;🚕 taxi;🚌 bus;🚲 bicycle bike;✈️ airplane flight travel;🚀 rocket launch ship;⛵ sailboat;🚂 train locomotive;⌛ hourglass time;⏰ alarm clock;🌙 moon night;⭐ star;🌟 glowing star;☀️ sun sunny;⛅ cloud sun weather;🌧️ rain;⛈️ storm thunder;❄️ snowflake snow cold;🔥 fire hot lit;💧 droplet water;🌈 rainbow;⚡ lightning zap electric;🎉 party popper tada celebrate;🎊 confetti ball;🎁 gift present;🎈 balloon;🎄 christmas tree;🏆 trophy win;🥇 gold medal first;⚽ soccer football;🏀 basketball;🎮 video game controller;🎲 dice game;🎵 music note;🎧 headphones;📷 camera photo;🎬 clapper movie film;📱 mobile phone;💻 laptop computer;⌨️ keyboard;🖨️ printer;💾 floppy disk save;📁 folder;📄 page document;📅 calendar date;📌 pushpin;📎 paperclip;✂️ scissors cut;🔒 locked lock security;🔓 unlocked;🔑 key password;🔨 hammer tool;🛠️ tools wrench;⚙️ gear settings;🧪 test tube science;🔬 microscope;💡 light bulb idea;🔋 battery;🔌 plug electric;💰 money bag;💳 credit card;📈 chart increasing up graph;📉 chart decreasing down;📊 bar chart;✉️ envelope email mail;📦 package box;🔍 magnifying glass search;🔗 link chain;🚩 red flag;🏁 chequered flag finish;✅ check mark done yes;❌ cross mark no wrong;⚠️ warning caution;⛔ no entry stop;🚫 prohibited forbidden;❓ question mark;❗ exclamation;➕ plus add;➖ minus;♻️ recycle;🆗 ok button;🆕 new button;🔴 red circle;🟢 green circle;🔵 blue circle`.split(";").map((e) => { const sp = e.indexOf(" "); return { e: e.slice(0, sp), words: e.slice(sp + 1) }; });
const codepoints = (e: string) => [...e].map((c) => `U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`).join(" ");

// ---- benchmark statistics
const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
const variance = (a: number[]) => (a.length > 1 ? a.reduce((s, x) => s + (x - mean(a)) ** 2, 0) / (a.length - 1) : 0);
const r2 = (x: number) => +x.toFixed(3);

// ---- code to SVG
const KEYWORDS = new Set("abstract and as async await break case catch class const continue def default del delete do elif else enum export extends false final finally fn for from func function go if impl import in instanceof interface is let match mod module mut new nil none not null or package pass private protected pub public raise return self static struct super switch this throw throws trait true try type typeof undefined use var void when where while with yield".split(" "));
function codeSvg(code: string, theme: string, title: string, numbers: boolean) {
  const dark = theme !== "Light", C = dark ? { bg: "#1e1e2e", fg: "#cdd6f4", kw: "#cba6f7", str: "#a6e3a1", num: "#fab387", com: "#6c7086", ln: "#585b70", bar: "#313244" } : { bg: "#ffffff", fg: "#24292f", kw: "#cf222e", str: "#0a3069", num: "#0550ae", com: "#6e7781", ln: "#8c959f", bar: "#f6f8fa" };
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const lines = code.replace(/\t/g, "  ").replace(/\s+$/, "").split(/\r?\n/), lh = 20, cw = 8.4, pad = 20, top = 44, gutter = numbers ? String(lines.length).length * cw + 16 : 0;
  const width = Math.ceil(pad * 2 + gutter + Math.max(20, ...lines.map((l) => l.length)) * cw), height = top + lines.length * lh + pad;
  const paint = (line: string) => line.replace(/(\/\/.*$|#(?![\w{]).*$|--.*$)|("(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?|`(?:[^`\\]|\\.)*`?)|(\b\d[\d_.xXa-fA-F]*\b)|([A-Za-z_$][\w$]*)|([^\w"'`#/-]+|.)/g, (m, com, s, n, w) => {
    const color = com ? C.com : s ? C.str : n ? C.num : w && KEYWORDS.has(w) ? C.kw : "";
    return color ? `<tspan fill="${color}">${esc(m)}</tspan>` : esc(m);
  });
  const rows = lines.map((l, k) => `${numbers ? `<text x="${pad + gutter - 12}" y="${top + (k + 1) * lh - 5}" fill="${C.ln}" text-anchor="end">${k + 1}</text>` : ""}<text x="${pad + gutter}" y="${top + (k + 1) * lh - 5}" xml:space="preserve">${paint(l)}</text>`).join("\n");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Menlo, Consolas, 'DejaVu Sans Mono', monospace" font-size="14">
<rect width="100%" height="100%" rx="10" fill="${C.bg}"/>
<rect width="100%" height="32" rx="10" fill="${C.bar}"/><circle cx="20" cy="16" r="6" fill="#ff5f57"/><circle cx="40" cy="16" r="6" fill="#febc2e"/><circle cx="60" cy="16" r="6" fill="#28c840"/>
${title ? `<text x="${width / 2}" y="21" fill="${C.ln}" text-anchor="middle" font-size="12">${esc(title)}</text>\n` : ""}<g fill="${C.fg}">
${rows}
</g>
</svg>
`;
}

const durationText = (min: number) => { const d = Math.floor(min / 1440), h = Math.floor((min % 1440) / 60), m = Math.round(min % 60); return [d && `${d}d`, h && `${h}h`, `${m}m`].filter(Boolean).join(" "); };

export const tools: Tool[] = ([
  tool({
    id: "ascii-table", name: "ASCII Table", group: "dev", summary: "Character codes in decimal, hex, octal and binary, with control-character names.",
    in: [{ name: "range", kind: "choice", options: ["0–127 (ASCII)", "128–255 (Latin-1)", "0–255"], value: "0–127 (ASCII)" }, { name: "filter", hint: "Optional: only rows containing this" }],
    run: (i) => {
      const [a, b] = i.range === "128–255 (Latin-1)" ? [128, 255] : i.range === "0–255" ? [0, 255] : [0, 127], f = String(i.filter ?? "").trim().toLowerCase();
      const rows = Array.from({ length: b - a + 1 }, (_, k) => a + k).map((n) => `${String(n).padStart(3)}  ${n.toString(16).toUpperCase().padStart(2, "0")}  ${n.toString(8).padStart(3, "0")}  ${n.toString(2).padStart(8, "0")}  ${charName(n)}`);
      const raw = String(i.filter ?? "").trim(), keep = (n: number) => !raw || charName(n) === raw || (charName(n).length > 1 && charName(n).toLowerCase() === f) || String(n) === raw;
      return ["Dec Hex Oct  Binary    Char", ...rows.filter((_, k) => keep(a + k))].join("\n");
    },
    tests: [[{ range: "0–127 (ASCII)", filter: "a" }, "Dec Hex Oct  Binary    Char\n 97  61  141  01100001  a"], [{ filter: "esc" }, "Dec Hex Oct  Binary    Char\n 27  1B  033  00011011  ESC"]],
  }),
  tool({
    id: "ascii-text-drawer", name: "ASCII Text Drawer", group: "text", summary: "Draw big banner letters out of characters.",
    in: [{ name: "input", kind: "long", value: "Hello" }, { name: "char", label: "Draw with", value: "#" }, { name: "gap", label: "Letter spacing", kind: "number", value: 1 }],
    run: (i) => banner(String(i.input ?? ""), String(i.char || "#"), Number(i.gap ?? 1)),
    tests: [[{ input: "HI" }, "#  # ###\n#  #  #\n####  #\n#  #  #\n#  # ###"], [{ input: "a1", char: "@", gap: 2 }, " @@    @\n@  @  @@\n@@@@   @\n@  @   @\n@  @  @@@"]],
  }),
  tool({
    id: "axios-generator", name: "Axios Code Generator", group: "dev", summary: "Write the axios call for an HTTP request.", in: reqIn,
    run: (i) => toAxios(reqOf(i)),
    tests: [
      [{ method: "POST", url: "https://api.example.com/items", headers: "Content-Type: application/json", body: "{\"name\":\"x\",\"n\":1}" }, "import axios from \"axios\";\n\nconst response = await axios({\n  method: \"post\",\n  url: \"https://api.example.com/items\",\n  headers: {\n    \"Content-Type\": \"application/json\"\n  },\n  data: {\n    \"name\": \"x\",\n    \"n\": 1\n  }\n});\nconsole.log(response.data);"],
      [{ method: "GET", url: "https://x.org" }, "import axios from \"axios\";\n\nconst response = await axios({\n  method: \"get\",\n  url: \"https://x.org\"\n});\nconsole.log(response.data);"],
    ],
  }),
  tool({
    id: "fetch-generator", name: "fetch() Code Generator", group: "dev", summary: "Write the fetch() call for an HTTP request.", in: reqIn,
    run: (i) => toFetch(reqOf(i)),
    tests: [
      [{ method: "POST", url: "https://api.example.com/items", headers: "Content-Type: application/json", body: "{\"a\":[1,2]}" }, "const response = await fetch(\"https://api.example.com/items\", {\n  method: \"POST\",\n  headers: {\n    \"Content-Type\": \"application/json\"\n  },\n  body: JSON.stringify({\n    \"a\": [\n      1,\n      2\n    ]\n  })\n});\nconst data = await response.json();\nconsole.log(data);"],
      [{ method: "GET", url: "https://x.org/a?b=1" }, "const response = await fetch(\"https://x.org/a?b=1\");\nconst data = await response.text();\nconsole.log(data);"],
    ],
  }),
  tool({
    id: "curl-converter", name: "cURL Converter", group: "dev", summary: "Turn a curl command into fetch, axios or Python requests code.",
    in: [{ name: "input", kind: "long", label: "curl command" }, { name: "target", kind: "choice", options: ["JavaScript fetch", "JavaScript axios", "Python requests", "JSON"], value: "JavaScript fetch" }],
    run: (i) => { const r = parseCurl(String(i.input ?? "")); return i.target === "Python requests" ? toPython(r) : i.target === "JavaScript axios" ? toAxios(r) : i.target === "JSON" ? (r as never) : toFetch(r); },
    tests: [
      [{ input: "curl -X POST 'https://api.example.com/v1/items' \\\n  -H 'Authorization: Bearer abc' \\\n  -d '{\"name\": \"x\"}'" }, "const response = await fetch(\"https://api.example.com/v1/items\", {\n  method: \"POST\",\n  headers: {\n    \"Authorization\": \"Bearer abc\",\n    \"Content-Type\": \"application/json\"\n  },\n  body: JSON.stringify({\n    \"name\": \"x\"\n  })\n});\nconst data = await response.json();\nconsole.log(data);"],
      [{ input: "curl -s -u bob:pw -d a=1 -d b=2 https://x.org/form", target: "Python requests" }, "import requests\n\nheaders = {\n    \"Content-Type\": \"application/x-www-form-urlencoded\",\n}\ndata = \"a=1&b=2\"\n\nresponse = requests.post(\"https://x.org/form\", headers=headers, data=data, auth=(\"bob\", \"pw\"))\nprint(response.text)"],
      [{ input: "curl -G https://x.org/s --data-urlencode \"q=a b\" -A \"Bot 1\"", target: "JSON" }, { method: "GET", url: "https://x.org/s?q=a%20b", headers: [["User-Agent", "Bot 1"]] }],
    ],
  }),
  tool({
    id: "benchmark-builder", name: "Benchmark Builder", group: "data", summary: "Compare timing samples from several runs: mean, variance and how much slower each is than the best.",
    in: [{ name: "input", kind: "long", label: "Suites", hint: "One per line — Name: 12, 13.5, 11" }, { name: "unit", value: "ms" }],
    run: (i) => {
      const suites = String(i.input ?? "").split(/\r?\n/).map((l) => l.match(/^\s*([^:]+?)\s*:\s*(.+)$/)).filter((m): m is RegExpMatchArray => !!m).map((m) => ({ name: m[1], v: m[2].split(/[\s,;]+/).filter(Boolean).map(Number).filter((x) => !Number.isNaN(x)) })).filter((s) => s.v.length);
      if (!suites.length) throw new Error("Add suites like  Name: 12, 13.5, 11");
      const sorted = suites.map((s) => ({ ...s, mean: mean(s.v), variance: variance(s.v) })).sort((a, b) => a.mean - b.mean), best = sorted[0].mean, u = String(i.unit ?? "ms");
      return sorted.map((s, k) => `${k + 1}. ${s.name}: mean ${r2(s.mean)} ${u}, variance ${r2(s.variance)}, ${s.v.length} samples${k ? ` — ${r2(s.mean / best)}× slower than ${sorted[0].name}` : " — fastest"}`).join("\n");
    },
    tests: [[{ input: "Loop: 10, 12, 14\nMap: 20, 20, 23\nForEach: 15" }, "1. Loop: mean 12 ms, variance 4, 3 samples — fastest\n2. ForEach: mean 15 ms, variance 0, 1 samples — 1.25× slower than Loop\n3. Map: mean 21 ms, variance 3, 3 samples — 1.75× slower than Loop"],
      [{ input: "A: 1 1\nB: 2 2", unit: "s" }, "1. A: mean 1 s, variance 0, 2 samples — fastest\n2. B: mean 2 s, variance 0, 2 samples — 2× slower than A"]],
  }),
  tool({
    id: "clamp-generator", name: "CSS clamp() Generator", group: "design", summary: "Fluid sizes: a clamp() that grows linearly between two viewport widths.",
    in: [{ name: "minSize", label: "Min size (px)", kind: "number", value: 16 }, { name: "maxSize", label: "Max size (px)", kind: "number", value: 24 }, { name: "minViewport", label: "Min viewport (px)", kind: "number", value: 320 },
      { name: "maxViewport", label: "Max viewport (px)", kind: "number", value: 1280 }, { name: "root", label: "Root font size (px)", kind: "number", value: 16 }, { name: "unit", kind: "choice", options: ["rem", "px"], value: "rem" }],
    run: (i) => {
      const [a, b, va, vb, root] = [i.minSize, i.maxSize, i.minViewport, i.maxViewport, i.root].map(Number);
      if (vb <= va) throw new Error("Max viewport must be wider than min viewport");
      const slope = (b - a) / (vb - va), icpt = a - slope * va, f = (px: number) => (i.unit === "px" ? `${+px.toFixed(4)}px` : `${+(px / root).toFixed(4)}rem`);
      return `clamp(${f(Math.min(a, b))}, ${f(icpt)} + ${+(slope * 100).toFixed(4)}vw, ${f(Math.max(a, b))})`;
    },
    tests: [[{ minSize: 16, maxSize: 24, minViewport: 320, maxViewport: 1280 }, "clamp(1rem, 0.8333rem + 0.8333vw, 1.5rem)"], [{ minSize: 40, maxSize: 20, minViewport: 400, maxViewport: 800, unit: "px" }, "clamp(20px, 60px + -5vw, 40px)"]],
  }),
  tool({
    id: "color-tools", name: "Color Converter", group: "design", summary: "Convert a colour between hex, RGB, HSL, HSV, HWB and CMYK.", in: [{ name: "input", label: "Colour", value: "#ff8000" }],
    run: (i) => colorFormats(String(i.input ?? "")),
    tests: [
      [{ input: "#ff8000" }, { hex: "#ff8000", rgb: "rgb(255, 128, 0)", hsl: "hsl(30, 100%, 50%)", hsv: "hsv(30, 100%, 100%)", hwb: "hwb(30 0% 0%)", cmyk: "cmyk(0%, 50%, 100%, 0%)" }],
      [{ input: "hsl(210, 50%, 40%)" }, (o) => (o as { hex: string }).hex === "#336699"],
      [{ input: "rgba(0, 0, 0, 0.5)" }, (o) => (o as { hex: string; hsl: string }).hex === "#00000080" && (o as { hsl: string }).hsl === "hsla(0, 0%, 0%, 0.5)"],
      [{ input: "cmyk(0%, 50%, 100%, 0%)" }, (o) => (o as { rgb: string }).rgb === "rgb(255, 128, 0)"],
    ],
  }),
  tool({
    id: "conventional-commit", name: "Conventional Commit Builder", group: "dev", summary: "Assemble a Conventional Commits message: type(scope)!: summary, body and footers.",
    in: [{ name: "type", kind: "choice", options: ["feat", "fix", "docs", "style", "refactor", "perf", "test", "build", "ci", "chore", "revert"], value: "feat" }, { name: "scope" }, { name: "description", label: "Summary" },
      { name: "body", kind: "long" }, { name: "breaking", label: "Breaking change (describe it)", kind: "long" }, { name: "refs", label: "Issue references", hint: "#12, #34" }],
    run: (i) => {
      const d = String(i.description ?? "").trim();
      if (!d) throw new Error("Write a short summary");
      const brk = String(i.breaking ?? "").trim(), scope = String(i.scope ?? "").trim(), refs = String(i.refs ?? "").trim(), body = String(i.body ?? "").trim();
      return [`${i.type ?? "feat"}${scope ? `(${scope})` : ""}${brk ? "!" : ""}: ${d}`, body, [brk && `BREAKING CHANGE: ${brk}`, refs && `Refs: ${refs}`].filter(Boolean).join("\n")].filter(Boolean).join("\n\n");
    },
    tests: [[{ type: "feat", scope: "api", description: "add search", body: "Adds /search.", breaking: "drops v1 routes", refs: "#12" }, "feat(api)!: add search\n\nAdds /search.\n\nBREAKING CHANGE: drops v1 routes\nRefs: #12"], [{ type: "fix", description: "typo" }, "fix: typo"]],
  }),
  tool({
    id: "crontab-generator", name: "Crontab Generator", group: "dev", summary: "Build a cron line from its five fields and read it back in plain English.",
    in: [{ name: "minute", value: "0" }, { name: "hour", value: "9" }, { name: "dayOfMonth", label: "Day of month", value: "*" }, { name: "month", value: "*" }, { name: "dayOfWeek", label: "Day of week", value: "1-5" }, { name: "command", value: "/usr/bin/backup.sh" }],
    run: (i) => { const expr = [i.minute, i.hour, i.dayOfMonth, i.month, i.dayOfWeek].map((x) => String(x ?? "*").trim() || "*").join(" "); return `${expr}${String(i.command ?? "").trim() ? ` ${String(i.command).trim()}` : ""}\n# ${describeCron(expr)}`; },
    tests: [
      [{ minute: "0", hour: "9", dayOfMonth: "*", month: "*", dayOfWeek: "1-5", command: "/usr/bin/backup.sh" }, "0 9 * * 1-5 /usr/bin/backup.sh\n# At 09:00 on Monday through Friday"],
      [{ minute: "*/15", hour: "*", dayOfMonth: "1,15", month: "1-6/2", dayOfWeek: "*", command: "" }, "*/15 * 1,15 1-6/2 *\n# At minute every 15 minutes on day-of-month 1, 15 in every 2 months from January through June"],
      [{ minute: "30", hour: "*", dayOfMonth: "*", month: "12", dayOfWeek: "0", command: "x" }, "30 * * 12 0 x\n# At minute 30 past every hour on Sunday in December"],
    ],
  }),
  tool({
    id: "code-to-image", name: "Code to Image", group: "image", summary: "Turn a code snippet into a shareable picture (SVG) with simple highlighting.",
    in: [{ name: "input", kind: "long", label: "Code" }, { name: "theme", kind: "choice", options: ["Dark", "Light"], value: "Dark" }, { name: "title", value: "" }, { name: "numbers", label: "Line numbers", kind: "bool", value: true }],
    run: (i) => file("code.svg", codeSvg(String(i.input ?? ""), i.theme ?? "Dark", String(i.title ?? ""), i.numbers !== false), "image/svg+xml"),
    tests: [
      [{ input: "const x = \"a<b\"; // hi\nreturn 42;", title: "demo.js" }, (o) => { const s = new TextDecoder().decode((o as { data: Uint8Array }).data); return s.startsWith("<svg") && s.includes("<tspan fill=\"#cba6f7\">const</tspan>") && s.includes("\"a&lt;b\"") && s.includes(">42<") && s.includes(">demo.js<") && s.includes(">2</text>"); }],
      [{ input: "", theme: "Light", numbers: false }, (o) => new TextDecoder().decode((o as { data: Uint8Array }).data).includes("fill=\"#ffffff\"")],
    ],
  }),
  tool({
    id: "convert-coordinate-format", name: "Convert Coordinate Format", group: "data", summary: "Convert latitude/longitude between decimal degrees, degrees-minutes(-seconds) and geohash.",
    in: [{ name: "input", value: "51.5007, -0.1246" }, { name: "format", label: "Output format", kind: "choice", options: ["Degrees Minutes Seconds", "Degrees Decimal Minutes", "Decimal Degrees", "Geohash"], value: "Degrees Minutes Seconds" },
      { name: "precision", label: "Decimal places / geohash length", kind: "number", value: 2 }],
    run: (i) => {
      const [lat, lon] = parseCoords(String(i.input ?? "")), p = Number(i.precision ?? 2);
      if (Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new Error("Latitude must be within ±90 and longitude within ±180");
      if (i.format === "Geohash") return geohashEncode(lat, lon, Math.max(1, Math.min(12, p)));
      return `${formatCoord(lat, true, i.format, p)}, ${formatCoord(lon, false, i.format, p)}`;
    },
    tests: [
      [{ input: "51.5007, -0.1246" }, "51° 30' 2.52\" N, 0° 7' 28.56\" W"],
      [{ input: "57.64911, 10.40744", format: "Geohash", precision: 11 }, "u4pruydqqvj"],
      [{ input: "u4pruydqqvj", format: "Decimal Degrees", precision: 5 }, "57.64911, 10.40744"],
      [{ input: "40° 26' 46\" N, 79° 58' 56\" W", format: "Degrees Decimal Minutes", precision: 3 }, "40° 26.767' N, 79° 58.933' W"],
    ],
  }),
  tool({
    id: "date-time-delta", name: "Date Time Delta", group: "time", summary: "Add or subtract days, hours, minutes and seconds from a date and time.",
    in: [{ name: "input", label: "Date & time", value: "2024-01-31T12:00:00Z" }, { name: "operation", kind: "choice", options: ["Add", "Subtract"], value: "Add" },
      { name: "days", kind: "number", value: 0 }, { name: "hours", kind: "number", value: 0 }, { name: "minutes", kind: "number", value: 0 }, { name: "seconds", kind: "number", value: 0 }],
    run: (i) => {
      const t = String(i.input ?? "").trim(), d = /^\d+(\.\d+)?$/.test(t) ? new Date(Number(t) * (t.length > 11 ? 1 : 1000)) : new Date(t);
      if (Number.isNaN(d.getTime())) throw new Error(`Can't read the date "${t}"`);
      const ms = ((Number(i.days ?? 0) * 24 + Number(i.hours ?? 0)) * 60 + Number(i.minutes ?? 0)) * 60000 + Number(i.seconds ?? 0) * 1000;
      return new Date(d.getTime() + (i.operation === "Subtract" ? -ms : ms)).toISOString();
    },
    tests: [[{ input: "2024-01-31T12:00:00Z", days: 1, hours: 2 }, "2024-02-01T14:00:00.000Z"], [{ input: "1700000000", operation: "Subtract", minutes: 90, seconds: 1.5 }, "2023-11-14T20:43:18.500Z"]],
  }),
  tool({
    id: "docker-run-to-docker-compose-converter", name: "Docker Run to Docker Compose", group: "dev", summary: "Turn a docker run command into a docker-compose.yml service.", in: [{ name: "input", kind: "long", label: "docker run command" }],
    run: (i) => dockerToCompose(String(i.input ?? "")),
    tests: [
      [{ input: "docker run -d --name web -p 8080:80 -v /srv/html:/usr/share/nginx/html:ro -e TZ=UTC --restart unless-stopped nginx:1.27" }, "services:\n  web:\n    image: nginx:1.27\n    container_name: web\n    ports:\n      - \"8080:80\"\n    volumes:\n      - /srv/html:/usr/share/nginx/html:ro\n    environment:\n      - TZ=UTC\n    restart: unless-stopped"],
      [{ input: "docker run --rm -it --network=host alpine sh -c 'echo hi'" }, "services:\n  alpine:\n    image: alpine\n    tty: true\n    stdin_open: true\n    network_mode: host\n    command: [\"sh\", \"-c\", \"echo hi\"]"],
    ],
  }),
  tool({
    id: "emoji-picker", name: "Emoji Picker", group: "text", summary: "Find emoji by keyword, with their code points.", in: [{ name: "search", value: "heart" }],
    run: (i) => { const w = String(i.search ?? "").toLowerCase().split(/\s+/).filter(Boolean); const hits = EMOJI.filter((x) => w.every((t) => x.words.split(" ").some((k) => k.startsWith(t)))); return hits.length ? hits.map((x) => `${x.e}  ${x.words.split(" ").slice(0, 3).join(" ")}  ${codepoints(x.e)}`).join("\n") : "No emoji found"; },
    tests: [[{ search: "rocket" }, "🚀  rocket launch ship  U+1F680"], [{ search: "pizza taco" }, "No emoji found"], [{ search: "red heart" }, "❤️  red heart love  U+2764 U+FE0F"]],
  }),
  tool({
    id: "eta-calculator", name: "ETA Calculator", group: "time", summary: "When will a job finish? From the total amount, the rate and the start time.",
    in: [{ name: "total", label: "Total amount", kind: "number", value: 186 }, { name: "done", label: "Amount per period", kind: "number", value: 3 }, { name: "period", label: "Period (minutes)", kind: "number", value: 5 }, { name: "start", label: "Start (ISO time)", value: "2024-01-01T10:00:00Z" }],
    run: (i) => {
      const per = Number(i.done ?? 0), mins = (Number(i.total ?? 0) / per) * Number(i.period ?? 0), start = new Date(String(i.start ?? ""));
      if (!(per > 0)) throw new Error("Amount per period must be more than 0");
      if (Number.isNaN(start.getTime())) throw new Error("Start must be a date and time");
      return { duration: durationText(mins), minutes: +mins.toFixed(2), end: new Date(start.getTime() + mins * 60000).toISOString() };
    },
    tests: [[{ total: 186, done: 3, period: 5, start: "2024-01-01T10:00:00Z" }, { duration: "5h 10m", minutes: 310, end: "2024-01-01T15:10:00.000Z" }], [{ total: 1000, done: 7, period: 60, start: "2024-03-01T00:00:00Z" }, { duration: "5d 22h 51m", minutes: 8571.43, end: "2024-03-06T22:51:25.714Z" }]],
  }),
  tool({
    id: "grid-calculator", name: "8px Grid Calculator", group: "design", summary: "Snap a size to the nearest multiple of your grid unit, and list the scale.",
    in: [{ name: "value", label: "Size (px)", kind: "number", value: 13 }, { name: "unit", label: "Grid unit (px)", kind: "number", value: 8 }, { name: "steps", label: "Scale steps", kind: "number", value: 10 }],
    run: (i) => {
      const v = Number(i.value ?? 0), u = Number(i.unit ?? 8);
      if (!(u > 0)) throw new Error("Grid unit must be positive");
      const down = Math.floor(v / u) * u, up = Math.ceil(v / u) * u, near = v - down < up - v ? down : up;
      return `${v}px → ${near}px (${near / u} × ${u})\nRound down: ${down}px · Round up: ${up}px\nScale: ${[u / 2, ...Array.from({ length: Number(i.steps ?? 10) }, (_, k) => (k + 1) * u)].join(", ")}`;
    },
    tests: [[{ value: 13, unit: 8, steps: 4 }, "13px → 16px (2 × 8)\nRound down: 8px · Round up: 16px\nScale: 4, 8, 16, 24, 32"], [{ value: 11, unit: 4, steps: 2 }, "11px → 12px (3 × 4)\nRound down: 8px · Round up: 12px\nScale: 2, 4, 8"]],
  }),
] as Tool[]).map(withDefaults);
