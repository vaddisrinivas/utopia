// CSV / TSV / spreadsheet tools. Pasted CSV in (first row = headers), CSV or a report out.
import { UserError } from "@utopia/util/say";
import { inflateSync, strToU8, zipSync } from "fflate";
import { file, str, tool, unb64, type Bytes, type Check, type Field, type Inputs, type Out, type Tool } from "./kit";
import {
  cell, col, cols, colType, column, csvCell, markdownTable, num, objectsToTable, parseCsv, parseJson, percentile, prettyTable, rng, round, stats,
  table, tableCsv, tableToObjects, toCsv, type Json, type Table,
} from "./dataLib";
import { readWorkbook, writeXlsx } from "./dataSheet";
import { escText } from "./dataXml";
import { toYaml } from "./dataYaml";

const CSV: Field = { name: "csv", label: "CSV", kind: "long", hint: "Paste CSV; the first row holds the column names" };
const t = (s: string) => s.replace(/^\n/, "");
/** A tool that reads one pasted CSV table. */
const csvTool = (id: string, name: string, summary: string, extra: Field[], run: (tb: Table, i: Inputs) => Out, tests: Check[]): Tool =>
  tool({ id, name, summary, group: "data", in: [CSV, ...extra], run: (i) => run(table(String(i.csv ?? "")), i), tests });
const field = (name: string, label: string, hint?: string, value?: string): Field => ({ name, label, hint, ...(value !== undefined && { value }) });
const DELIMS: Record<string, string> = { comma: ",", semicolon: ";", tab: "\t", pipe: "|" };

// ---- mock data (shared with the JSON mock generator) ----
const FIRST = "Ava Ben Chloe Dan Ella Finn Grace Hugo Isla Jack Kara Leo Mia Noah Olive Paul Quinn Ruby Sam Tara Umar Vera Will Xena Yusuf Zoe Aria Liam Nora Omar".split(" ");
const LAST = "Smith Jones Patel Garcia Kim Nguyen Brown Silva Müller Rossi Khan Cohen Sato Ali Novak Dubois Okafor Larsen Costa Murphy Ivanov Chen Lopez Walker Haddad".split(" ");
const CITY = "Lisbon Austin Osaka Nairobi Toronto Berlin Melbourne Bogotá Seoul Dublin Mumbai Oslo Lagos Denver Prague".split(" ");
const COUNTRY = "Portugal|United States|Japan|Kenya|Canada|Germany|Australia|Colombia|South Korea|Ireland|India|Norway|Nigeria|Czechia|Brazil".split("|");
const COMPANY = "Acme|Globex|Initech|Umbrella|Hooli|Stark Industries|Wayne Enterprises|Vandelay|Soylent|Tyrell|Cyberdyne|Wonka".split("|");
const WORDS = "lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua enim minim veniam quis nostrud".split(" ");
type Gen = (r: () => number, i: number) => Json;
// Latin letters with accents → plain ASCII (no reliance on String.normalize, which Hermes may lack).
const FOLD: Record<string, string> = Object.fromEntries("àáâãäåā:a çćč:c ďđ:d èéêëēė:e ìíîïī:i ñń:n òóôõöøō:o ùúûüū:u ýÿ:y šś:s žźż:z ł:l ß:ss æ:ae œ:oe".split(" ").flatMap((g) => { const [cs, to] = g.split(":"); return [...cs].map((c) => [c, to]); }));
const fold = (c: string) => FOLD[c.toLowerCase()] ?? "";
const pick = <T,>(r: () => number, a: T[]) => a[Math.floor(r() * a.length)];
const between = (r: () => number, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
function generator(type: string, arg: string): Gen {
  const range = (dlo: number, dhi: number) => { const m = /^\s*(-?[\d.]+)\s*(?:-|\.\.|,)\s*(-?[\d.]+)\s*$/.exec(arg); return m ? [+m[1], +m[2]] : [dlo, dhi]; };
  const dates = () => { const m = /^\s*(\d{4}-\d{2}-\d{2})\s*(?:\.\.|,|to)\s*(\d{4}-\d{2}-\d{2})\s*$/.exec(arg); return m ? [Date.parse(m[1]), Date.parse(m[2])] : [Date.UTC(2020, 0, 1), Date.UTC(2025, 11, 31)]; };
  switch (type.toLowerCase()) {
    case "id": case "row": return (_, i) => i + 1;
    case "uuid": return (r) => "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => { const v = Math.floor(r() * 16); return (c === "x" ? v : (v & 3) | 8).toString(16); });
    case "first": case "firstname": return (r) => pick(r, FIRST);
    case "last": case "lastname": return (r) => pick(r, LAST);
    case "name": case "fullname": return (r) => `${pick(r, FIRST)} ${pick(r, LAST)}`;
    case "email": return (r) => `${pick(r, FIRST)}.${pick(r, LAST)}${between(r, 1, 99)}@example.com`.toLowerCase().replace(/[^\x00-\x7f]/g, fold);
    case "phone": return (r) => `+1-555-${between(r, 100, 999)}-${String(between(r, 0, 9999)).padStart(4, "0")}`;
    case "city": return (r) => pick(r, CITY);
    case "country": return (r) => pick(r, COUNTRY);
    case "company": return (r) => pick(r, COMPANY);
    case "word": return (r) => pick(r, WORDS);
    case "sentence": return (r) => { const s = Array.from({ length: between(r, 4, 10) }, () => pick(r, WORDS)).join(" "); return s[0].toUpperCase() + s.slice(1) + "."; };
    case "int": case "integer": case "number": { const [lo, hi] = range(0, 100); return (r) => between(r, lo, hi); }
    case "float": case "decimal": case "price": { const [lo, hi] = range(0, type === "price" ? 500 : 1); return (r) => Math.round((lo + r() * (hi - lo)) * 100) / 100; }
    case "bool": case "boolean": return (r) => r() < 0.5;
    case "date": { const [lo, hi] = dates(); return (r) => new Date(lo + Math.floor(r() * ((hi - lo) / 86400000 + 1)) * 86400000).toISOString().slice(0, 10); }
    case "datetime": { const [lo, hi] = dates(); return (r) => new Date(lo + Math.floor(r() * (hi - lo + 86400000) / 1000) * 1000).toISOString().replace(/\.\d+Z$/, "Z"); }
    case "pick": case "enum": case "oneof": { const opts = arg.split(/[|/;]/).map((s) => s.trim()).filter(Boolean); if (!opts.length) throw new UserError("pick needs options, e.g. pick(red|green|blue)"); return (r) => pick(r, opts); }
    case "color": return (r) => "#" + Math.floor(r() * 0x1000000).toString(16).padStart(6, "0");
    case "url": return (r) => `https://${pick(r, COMPANY).toLowerCase().replace(/\s+/g, "")}.example.com/${pick(r, WORDS)}`;
    case "ip": return (r) => Array.from({ length: 4 }, () => between(r, 1, 254)).join(".");
    case "zip": return (r) => String(between(r, 10000, 99999));
    case "const": case "text": return () => arg;
    default: throw new UserError("{m}", { m: `Unknown field type "${type}". Try id, uuid, name, first, last, email, phone, city, country, company, word, sentence, int(1-10), float(0-1), price, bool, date, datetime, pick(a|b), color, url, ip, zip` });
  }
}
/** Parse "name:type(arg), …" and make `n` rows. */
export function mockRows(spec: string, n: number, seed?: unknown): { head: string[]; rows: Json[][] } {
  const parts: string[] = [];
  let depth = 0, cur = "";
  for (const c of String(spec ?? "")) { if (c === "(") depth++; if (c === ")") depth--; if ((c === "," || c === "\n") && !depth) { parts.push(cur); cur = ""; } else cur += c; }
  parts.push(cur);
  const fields = parts.map((p) => p.trim()).filter(Boolean).map((p) => {
    const m = /^([^:]+?)\s*(?::\s*([A-Za-z]+)\s*(?:\((.*)\))?)?$/.exec(p);
    if (!m) throw new UserError("{m}", { m: `Can't read field "${p}" (use name:type)` });
    return { name: m[1], gen: generator(m[2] ?? m[1], m[3] ?? "") };
  });
  if (!fields.length) throw new UserError("Describe at least one field, e.g. id:id, name:name");
  const r = rng(seed), count = Math.max(0, Math.min(100000, Math.floor(n)));
  return { head: fields.map((f) => f.name), rows: Array.from({ length: count }, (_, i) => fields.map((f) => f.gen(r, i))) };
}

// ---- charts ----
const PALETTE = ["#4e79a7", "#f28e2b", "#e15759", "#76b7b2", "#59a14f", "#edc948", "#b07aa1", "#ff9da7"];
function niceTicks(lo: number, hi: number, n = 5) {
  if (lo === hi) { hi = lo + 1; lo = Math.min(0, lo); }
  const step0 = (hi - lo) / n, mag = 10 ** Math.floor(Math.log10(step0)), step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= step0)!;
  const a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step, ticks: number[] = [];
  for (let v = a; v <= b + step / 2; v += step) ticks.push(round(v));
  return ticks;
}
function chartSvg(tb: Table, x: string, ys: string, kind: string, title: string): string {
  const xi = col(tb, x || tb.head[0]);
  const yi = ys.trim() ? cols(tb, ys) : tb.head.map((_, i) => i).filter((i) => i !== xi && ["integer", "real"].includes(colType(column(tb, i))));
  if (!yi.length) throw new UserError("No numeric columns to plot; name them in Y columns");
  const labels = tb.rows.map((r) => cell(r, xi)), series = yi.map((i) => ({ name: tb.head[i], vals: tb.rows.map((r) => num(cell(r, i)) ?? 0) }));
  const W = 720, H = 420, L = 64, R = 20, T = title ? 44 : 20, B = 80, pw = W - L - R, ph = H - T - B;
  const esc = (s: string) => escText(s).replace(/"/g, "&quot;");
  const cut = (s: string, n = 14) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
  const out: string[] = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Helvetica, Arial, sans-serif" font-size="12">`, `<rect width="${W}" height="${H}" fill="#fff"/>`];
  if (title) out.push(`<text x="${W / 2}" y="26" text-anchor="middle" font-size="16" font-weight="bold">${esc(title)}</text>`);
  if (kind === "pie") {
    const vals = series[0].vals.map((v) => Math.max(0, v)), total = vals.reduce((a, b) => a + b, 0) || 1, cx = L + pw / 2 - 90, cy = T + ph / 2 + 20, rad = Math.min(pw, ph + 40) / 2 - 10;
    let a0 = -Math.PI / 2;
    vals.forEach((v, k) => {
      const a1 = a0 + (v / total) * Math.PI * 2, large = a1 - a0 > Math.PI ? 1 : 0, p = (a: number) => `${(cx + rad * Math.cos(a)).toFixed(2)} ${(cy + rad * Math.sin(a)).toFixed(2)}`;
      out.push(vals.length === 1 || v === total ? `<circle cx="${cx}" cy="${cy}" r="${rad}" fill="${PALETTE[k % 8]}"/>` : `<path d="M ${cx} ${cy} L ${p(a0)} A ${rad} ${rad} 0 ${large} 1 ${p(a1)} Z" fill="${PALETTE[k % 8]}" stroke="#fff"/>`);
      out.push(`<rect x="${cx + rad + 30}" y="${T + 10 + k * 20}" width="12" height="12" fill="${PALETTE[k % 8]}"/><text x="${cx + rad + 48}" y="${T + 20 + k * 20}">${esc(cut(labels[k], 24))} (${round((v / total) * 100)}%)</text>`);
      a0 = a1;
    });
  } else {
    const all = series.flatMap((s) => s.vals), ticks = niceTicks(Math.min(0, ...all), Math.max(0, ...all)), lo = ticks[0], hi = ticks[ticks.length - 1];
    const y = (v: number) => T + ph - ((v - lo) / (hi - lo)) * ph, n = labels.length || 1, band = pw / n;
    for (const tk of ticks) out.push(`<line x1="${L}" x2="${W - R}" y1="${y(tk).toFixed(1)}" y2="${y(tk).toFixed(1)}" stroke="#e5e5e5"/><text x="${L - 8}" y="${(y(tk) + 4).toFixed(1)}" text-anchor="end" fill="#555">${tk}</text>`);
    labels.forEach((lb, k) => { const cx = L + band * (k + 0.5); out.push(`<text transform="translate(${cx.toFixed(1)},${T + ph + 14}) rotate(${n > 8 ? 40 : 0})" text-anchor="${n > 8 ? "start" : "middle"}" fill="#333">${esc(cut(lb))}</text>`); });
    series.forEach((s, si) => {
      const c = PALETTE[si % 8];
      if (kind === "line") out.push(`<polyline fill="none" stroke="${c}" stroke-width="2" points="${s.vals.map((v, k) => `${(L + band * (k + 0.5)).toFixed(1)},${y(v).toFixed(1)}`).join(" ")}"/>`, ...s.vals.map((v, k) => `<circle cx="${(L + band * (k + 0.5)).toFixed(1)}" cy="${y(v).toFixed(1)}" r="3" fill="${c}"/>`));
      else { const bw = (band * 0.8) / series.length; s.vals.forEach((v, k) => out.push(`<rect x="${(L + band * k + band * 0.1 + bw * si).toFixed(1)}" y="${Math.min(y(v), y(0)).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.abs(y(v) - y(0)).toFixed(1)}" fill="${c}"><title>${esc(labels[k])}: ${v}</title></rect>`)); }
    });
    out.push(`<line x1="${L}" x2="${W - R}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}" stroke="#333"/><line x1="${L}" x2="${L}" y1="${T}" y2="${T + ph}" stroke="#333"/>`);
    if (series.length > 1) series.forEach((s, si) => out.push(`<rect x="${L + si * 120}" y="${H - 22}" width="12" height="12" fill="${PALETTE[si % 8]}"/><text x="${L + si * 120 + 18}" y="${H - 12}">${esc(cut(s.name))}</text>`));
  }
  out.push("</svg>");
  return out.join("\n");
}

// ---- profiling ----
function profile(tb: Table) {
  return tb.head.map((h, i) => {
    const vals = column(tb, i), present = vals.filter((v) => v.trim() !== ""), type = colType(vals), counts = new Map<string, number>();
    for (const v of present) counts.set(v, (counts.get(v) ?? 0) + 1);
    const top = [...counts].sort((a, b) => b[1] - a[1])[0];
    const nums = type === "integer" || type === "real" ? present.map(Number) : [];
    const sorted = nums.length ? [...nums].sort((a, b) => a - b) : [...present].sort();
    return { column: h, type, values: present.length, nulls: vals.length - present.length, unique: counts.size, min: sorted.length ? String(sorted[0]) : "", max: sorted.length ? String(sorted[sorted.length - 1]) : "", mean: nums.length ? String(round(nums.reduce((a, b) => a + b, 0) / nums.length)) : "", top: top ? `${top[0]} (${top[1]})` : "" };
  });
}

const SORTS = ["text A→Z", "text Z→A", "number low→high", "number high→low"];
function sortRows(tb: Table, i: number, how: string) {
  const numeric = how.startsWith("number"), desc = how.endsWith("Z→A") || how.endsWith("high→low");
  const k = (r: string[]) => cell(r, i);
  return [...tb.rows].sort((a, b) => {
    if (numeric) { const x = num(k(a)), y = num(k(b)); if (x === undefined || y === undefined) return x === y ? 0 : x === undefined ? 1 : -1; return desc ? y - x : x - y; }
    const c = k(a).localeCompare(k(b), undefined, { numeric: true, sensitivity: "base" });
    return desc ? -c : c;
  });
}

const OPS = ["contains", "equals", "not equals", ">", ">=", "<", "<=", "starts with", "ends with", "matches regex", "is empty", "is not empty"];
function holds(v: string, op: string, want: string): boolean {
  const a = num(v), b = num(want), cmp = a !== undefined && b !== undefined ? a - b : v.localeCompare(want, undefined, { numeric: true });
  switch (op) {
    case "contains": return v.toLowerCase().includes(want.toLowerCase());
    case "equals": return a !== undefined && b !== undefined ? a === b : v.trim().toLowerCase() === want.trim().toLowerCase();
    case "not equals": return !holds(v, "equals", want);
    case ">": return cmp > 0;
    case ">=": return cmp >= 0;
    case "<": return cmp < 0;
    case "<=": return cmp <= 0;
    case "starts with": return v.toLowerCase().startsWith(want.toLowerCase());
    case "ends with": return v.toLowerCase().endsWith(want.toLowerCase());
    case "matches regex": return new RegExp(want, "i").test(v);
    case "is empty": return v.trim() === "";
    default: return v.trim() !== "";
  }
}

/** Any of CSV, TSV or a JSON array → rows (header first). */
function anyRows(text: string): string[][] {
  const s = text.trim();
  if (s.startsWith("[") || s.startsWith("{")) { const v = parseJson(s); const tb = objectsToTable(Array.isArray(v) ? v : [v]); return [tb.head, ...tb.rows]; }
  const first = s.split("\n")[0];
  return parseCsv(s, first.split("\t").length > first.split(",").length ? "\t" : ",");
}

const XLS_FIXTURE = "7VhdaBxVFD53dnYz2aTJ5s+fVuMa282/tPbBiNZs2qZaaE1IUywS0M1mksbsZuMmpQb/tql9UCwoffClUAqxIEpVBH1QMcEXQUURClV8SAUfooJbUUuhyfqdM3eTddnQbKziz57lzJ37zT33nrnn557ZLz6vmDv91voLlEV3k4sWU8XkycAUuDjd8REZGltMpVJpOFWgfxUt6JZtaMJ+bjDbvAhsadt6dVug/x71UAy/CfJTJ42ijdMk5UPXwWMy51uNzOIqx62WCuuvfX3O35zHXeBc8c/5nuO/BFwKXgcuA5c7RwBVgCvBVeBqcI34BNH14BvAN4LXgzeAbwLfDK4F3wL2g2/V+tymW+YA7ut1v7GQe/5SKrZgRY+b3lv3KZtcbH8BHvGmOSt+8S24j8bYN3aEImH/30XbRYeQYh1m4KTbcKfoJNAyekPQ9+W6TbwPFCR/m/boA0ZQdD8u1zq5lhHLvysyXwuyBX75MUfPMy/qIHCrDuS/YQpRJPspXbuntWYpTXN83WeP2vFQpNasoFc4tiZBfa3RaF/rwECt6aEzHJzBOQmrafo15c8I4Rk/4zy74L+sDjfyxOl/h09j73Ltc7MzPpmNN66At6yAN62AF+fECY4h+pjZ+BkHL13GTxgYlKAUt76ES9qKhEfayoQpbVWiSNrqhDv1iITCMazsczthM/4C1lH4zSoLTNR7XNEP9BDn+mSPLONJck5nddK1fyZvpZIkR+OHODksOqJwdlgzKohrkGov+pzTw4LOFk4H6xIOkCsUltPF60w6GoraOIgem5iESmPx4bAN8PBBexSrxUaAdYyNRRjr7dnfiROp2w7FW/xDcdsexcNdHXv2dRaT+gaFzE+Y+DcaoHnsUlV9Cgt46XnT2bCwVQNetnGNbg3WwsmHvj/kw1K87QB2gTNIhby5D+935dWLX+7t725/WPAELc+4yRB7qSN4Mms2iUSzXKdkbDVt5HMvsCNQ1zsctcf9D9iH/T2xaGi0pcceOhQJxesCW+4IdNTAvQJXHdcdGrL9ge6jssCzcg1Ama1C8+31GfcNuD/aen6q9XyyvTHj/jSSpMIrKvlNUYtqUWmZdKtoP+a26CntdN95y6XlPktVmct9A79J93Lfhd8TGeNN/EaKlvswnnqupFyboYy0j+lyxDJ86XsnnapywVQOzMiBuZzyZglbEHdzShjSPYWeWuoZYux0z4Wea6lnomfqnpJZWMcPUOwomcUpji4p9qvvPzIg6Yw0URZ5tJwhY4q0nCFyTYJ9Iv54dknOEDlLy7lkDJdkTxvcYz25mPqRulnj5P2OayYtHZCsKHRPbhY5M9kgeHHSl6MoNMgrcizDb3SvUUnveJyTlegeeAdJ+ebsRXoB0BCiecjKnEilC1Hv1WtRherO5XVqWJ9lOMnMebSLa8a9w+F4bDw2OOHvfDxsR/x33dnaG+q3IxFbdnP78OBg25+pnZWTytZMiymew8g1L80dO/Xz5a6Dvtdesqi5/u2v2AxP6pzCz9t0fR3UW7VH19kHdK09oOvtMV2jzy84tTPfb9ZyaVrNfT76M2Kc++zcyds3+E68DP1bLp/dycGVhfXpOj99BvgydF0JL9A/h67l97/YOSuGc8lwAkno3PAgVo/TCPWLHiN5618ph41zXKTy+K4OWek43YF1o4ixLujw6JrWd2V8g69Gpg68eylPdOGbwF6z/fiIyPf7f6P+VncO1X10CO8fxbcJ2343vGBQbMLIBL5ZYkBWpga9vjuP/d8Efn1p/Z1YISw62OKB+enTtob352NwovD/j9Dv"; // a LibreOffice-made .xls (raw deflate)

export const tools: Tool[] = [
  tool({
    id: "data.csv-concat", name: "Concatenate CSVs", summary: "Stack several CSV files; columns are merged by name and missing cells left empty.", group: "data",
    in: [{ name: "files", label: "CSV files", kind: "files", accept: "text/*" }],
    run: (i) => {
      const tabs = (i.files as Bytes[]).map((f) => table(str(f.data))), head: string[] = [];
      for (const tb of tabs) for (const h of tb.head) if (!head.includes(h)) head.push(h);
      return toCsv([head, ...tabs.flatMap((tb) => tb.rows.map((r) => head.map((h) => (tb.head.includes(h) ? cell(r, tb.head.indexOf(h)) : ""))))]);
    },
    tests: [
      [{ files: [file("a.csv", "a,b\n1,2"), file("b.csv", "b,c\n3,4\n5,6")] }, "a,b,c\n1,2,\n,3,4\n,5,6"],
      [{ files: [file("a.csv", "x\n1"), file("b.csv", "x\n2")] }, "x\n1\n2"],
    ],
  }),
  csvTool("data.csv-count", "Count CSV Rows", "How many data rows a CSV has (the header isn't counted).", [], (tb) => tb.rows.length, [
    [{ csv: "a,b\n1,2\n3,4" }, 2], [{ csv: 'a\n"multi\nline"\n' }, 1], [{ csv: "only,header" }, 0],
  ]),
  csvTool("data.csv-count-distinct", "Count Distinct Values", "How often each value (or combination of values) appears in the chosen columns.", [field("fields", "Columns", "comma-separated, e.g. city,state")], (tb, i) => {
    const ix = cols(tb, i.fields), counts = new Map<string, [string[], number]>();
    if (!ix.length) throw new UserError("Name at least one column");
    for (const r of tb.rows) { const k = ix.map((x) => cell(r, x)), key = JSON.stringify(k); const e = counts.get(key); if (e) e[1]++; else counts.set(key, [k, 1]); }
    return toCsv([[...ix.map((x) => tb.head[x]), "count"], ...[...counts.values()].sort((a, b) => b[1] - a[1]).map(([k, n]) => [...k, n])]);
  }, [
    [{ csv: "city,state\nA,X\nB,Y\nA,X\nA,Z", fields: "city,state" }, "city,state,count\nA,X,2\nB,Y,1\nA,Z,1"],
    [{ csv: "c\nx\ny\ny", fields: "c" }, "c,count\ny,2\nx,1"],
  ]),
  csvTool("data.csv-dedupe", "Remove Duplicate CSV Rows", "Keep the first of each identical row (or of rows that match on chosen columns).", [field("fields", "Compare columns", "optional; blank = whole row")], (tb, i) => {
    const ix = String(i.fields ?? "").trim() ? cols(tb, i.fields) : null, seen = new Set<string>();
    return tableCsv({ head: tb.head, rows: tb.rows.filter((r) => { const k = JSON.stringify(ix ? ix.map((x) => cell(r, x)) : r); return seen.has(k) ? false : (seen.add(k), true); }) });
  }, [
    [{ csv: "a,b\n1,2\n1,2\n1,3" }, "a,b\n1,2\n1,3"],
    [{ csv: "a,b\n1,2\n1,3\n2,3", fields: "a" }, "a,b\n1,2\n2,3"],
  ]),
  tool({
    id: "data.csv-delimiter", name: "Change CSV Delimiter", summary: "Re-write a delimited file with a different separator (quotes handled).", group: "data",
    in: [CSV, { name: "from", kind: "choice", options: Object.keys(DELIMS), value: "comma" }, { name: "to", kind: "choice", options: Object.keys(DELIMS), value: "semicolon" }],
    run: (i) => toCsv(parseCsv(String(i.csv ?? ""), DELIMS[i.from] ?? ","), DELIMS[i.to] ?? ";"),
    tests: [
      [{ csv: 'a,b\n"x;y",2', from: "comma", to: "semicolon" }, 'a;b\n"x;y";2'],
      [{ csv: "a;b\n1;2", from: "semicolon", to: "tab" }, "a\tb\n1\t2"],
    ],
  }),
  csvTool("data.csv-drop-columns", "Drop CSV Columns", "Remove the named columns.", [field("fields", "Columns to drop", "comma-separated")], (tb, i) => {
    const drop = new Set(cols(tb, i.fields)), keep = tb.head.map((_, k) => k).filter((k) => !drop.has(k));
    return toCsv([keep.map((k) => tb.head[k]), ...tb.rows.map((r) => keep.map((k) => cell(r, k)))]);
  }, [[{ csv: "a,b,c\n1,2,3", fields: "b" }, "a,c\n1,3"], [{ csv: "a,b,c\n1,2,3", fields: "a, c" }, "b\n2"]]),
  csvTool("data.csv-explode", "Explode CSV Column", "Split a multi-value cell into one row per value.", [field("column", "Column"), field("separator", "Separator", undefined, "|")], (tb, i) => {
    const c = col(tb, i.column), sep = String(i.separator ?? "|") || "|";
    return tableCsv({ head: tb.head, rows: tb.rows.flatMap((r) => cell(r, c).split(sep).map((v) => r.map((x, k) => (k === c ? v.trim() : x)))) });
  }, [
    [{ csv: "id,tags\n1,a|b\n2,c", column: "tags", separator: "|" }, "id,tags\n1,a\n1,b\n2,c"],
    [{ csv: "id,tags\n1,\n2,x; y", column: "tags", separator: ";" }, "id,tags\n1,\n2,x\n2,y"],
  ]),
  csvTool("data.csv-fill-down", "Fill Down CSV", "Copy the last non-empty value down into empty cells below it.", [field("fields", "Columns", "optional; blank = all")], (tb, i) => {
    const ix = String(i.fields ?? "").trim() ? cols(tb, i.fields) : tb.head.map((_, k) => k), last: string[] = [];
    return tableCsv({ head: tb.head, rows: tb.rows.map((r) => r.map((v, k) => (ix.includes(k) ? (v.trim() === "" ? last[k] ?? "" : (last[k] = v)) : v))) });
  }, [
    [{ csv: "g,v\nA,1\n,2\nB,3\n,4" }, "g,v\nA,1\nA,2\nB,3\nB,4"],
    [{ csv: "g,v\nA,1\n,", fields: "v" }, "g,v\nA,1\n,1"],
  ]),
  csvTool("data.csv-fill-empty", "Fill Empty CSV Cells", "Put a value into every empty cell.", [field("value", "Fill with", undefined, "N/A"), field("fields", "Columns", "optional; blank = all")], (tb, i) => {
    const ix = String(i.fields ?? "").trim() ? cols(tb, i.fields) : null, v = String(i.value ?? "N/A");
    return tableCsv({ head: tb.head, rows: tb.rows.map((r) => tb.head.map((_, k) => (cell(r, k).trim() === "" && (!ix || ix.includes(k)) ? v : cell(r, k)))) });
  }, [[{ csv: "a,b\n,1\n2,", value: "N/A" }, "a,b\nN/A,1\n2,N/A"], [{ csv: "a,b\n,", value: "0", fields: "b" }, "a,b\n,0"]]),
  csvTool("data.csv-fix-lengths", "Fix Ragged CSV", "Pad short rows (and the header) so every row has the same number of fields.", [{ name: "length", kind: "number", label: "Fields per row", hint: "optional; blank = longest row" }], (tb, i) => {
    const all = [tb.head, ...tb.rows], n = Number.isFinite(i.length) && i.length > 0 ? Math.floor(i.length) : Math.max(...all.map((r) => r.length));
    return toCsv(all.map((r) => Array.from({ length: n }, (_, k) => r[k] ?? "")));
  }, [[{ csv: "a,b,c\n1\n1,2,3,4" }, "a,b,c,\n1,,,\n1,2,3,4"], [{ csv: "a,b,c\n1,2,3", length: 2 }, "a,b\n1,2"]]),
  csvTool("data.csv-frequency", "CSV Value Frequency", "The most common values of a column, with counts.", [field("column", "Column"), { name: "limit", kind: "number", value: 10 }], (tb, i) => {
    const c = col(tb, i.column), counts = new Map<string, number>();
    for (const r of tb.rows) counts.set(cell(r, c), (counts.get(cell(r, c)) ?? 0) + 1);
    const lim = Number(i.limit) > 0 ? Number(i.limit) : Infinity;
    return toCsv([["value", "count"], ...[...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, lim)]);
  }, [
    [{ csv: "f\nb\na\nb\nc\na\nb", column: "f", limit: 2 }, "value,count\nb,3\na,2"],
    [{ csv: "f\n\nx", column: "f" }, "value,count\nx,1"],
  ]),
  csvTool("data.csv-head", "First N CSV Rows", "The header plus the first N rows.", [{ name: "n", label: "Rows", kind: "number", value: 10 }], (tb, i) => tableCsv({ head: tb.head, rows: tb.rows.slice(0, Math.max(0, Number(i.n ?? 10))) }), [
    [{ csv: "a\n1\n2\n3", n: 2 }, "a\n1\n2"], [{ csv: "a\n1", n: 5 }, "a\n1"],
  ]),
  csvTool("data.csv-headers", "CSV Column Names", "A numbered list of the CSV's columns.", [], (tb) => tb.head.map((h, k) => `${String(k + 1).padStart(String(tb.head.length).length)}  ${h}`).join("\n"), [
    [{ csv: "name,age\nA,1" }, "1  name\n2  age"], [{ csv: "a,b,c,d,e,f,g,h,i,j" }, " 1  a\n 2  b\n 3  c\n 4  d\n 5  e\n 6  f\n 7  g\n 8  h\n 9  i\n10  j"],
  ]),
  tool({
    id: "data.csv-join", name: "Join Two CSVs", summary: "Combine rows of two CSVs that share a key column (inner or left join).", group: "data",
    in: [{ name: "left", label: "Left CSV", kind: "long" }, { name: "right", label: "Right CSV", kind: "long" }, field("key", "Key column", "present in both"), { name: "how", label: "Join", kind: "choice", options: ["inner", "left"], value: "inner" }],
    run: (i) => {
      const a = table(String(i.left ?? "")), b = table(String(i.right ?? "")), ka = col(a, i.key), kb = col(b, i.key), idx = new Map<string, string[][]>();
      for (const r of b.rows) (idx.get(cell(r, kb)) ?? idx.set(cell(r, kb), []).get(cell(r, kb))!).push(r);
      const bc = b.head.map((_, k) => k).filter((k) => k !== kb), head = [...a.head, ...bc.map((k) => (a.head.includes(b.head[k]) ? `${b.head[k]}_2` : b.head[k]))];
      const rows = a.rows.flatMap((r) => { const m = idx.get(cell(r, ka)); return m ? m.map((x) => [...a.head.map((_, k) => cell(r, k)), ...bc.map((k) => cell(x, k))]) : i.how === "left" ? [[...a.head.map((_, k) => cell(r, k)), ...bc.map(() => "")]] : []; });
      return toCsv([head, ...rows]);
    },
    tests: [
      [{ left: "id,name\n1,Ann\n2,Bob\n3,Cy", right: "id,city,name\n1,Oslo,A\n3,Rome,C\n1,Bergen,A", key: "id" }, "id,name,city,name_2\n1,Ann,Oslo,A\n1,Ann,Bergen,A\n3,Cy,Rome,C"],
      [{ left: "k,v\nx,1\ny,2", right: "k,w\nx,9", key: "k", how: "left" }, "k,v,w\nx,1,9\ny,2,"],
    ],
  }),
  csvTool("data.csv-pretty", "Pretty-Print CSV", "An aligned, boxed table view of a CSV.", [], (tb) => prettyTable(tb.head, tb.rows), [
    [{ csv: "name,n\nAnn,10\nBo,2" }, t(`
┌──────┬────┐
│ name │ n  │
├──────┼────┤
│ Ann  │ 10 │
│ Bo   │ 2  │
└──────┴────┘`)],
    [{ csv: 'k,v\né,"a\nb"\nlong' }, t(`
┌──────┬─────┐
│ k    │ v   │
├──────┼─────┤
│ é    │ a b │
│ long │     │
└──────┴─────┘`)],
  ]),
  csvTool("data.csv-profile", "CSV Column Profile", "Per column: type, empty cells, unique values, min/max, mean and the most common value.", [], (tb) => {
    const p = profile(tb);
    return prettyTable(["column", "type", "nulls", "unique", "min", "max", "mean", "most common"], p.map((x) => [x.column, x.type, String(x.nulls), String(x.unique), x.min, x.max, x.mean, x.top]));
  }, [
    [{ csv: "n,s\n1,a\n3,b\n,a" }, t(`
┌────────┬─────────┬───────┬────────┬─────┬─────┬──────┬─────────────┐
│ column │ type    │ nulls │ unique │ min │ max │ mean │ most common │
├────────┼─────────┼───────┼────────┼─────┼─────┼──────┼─────────────┤
│ n      │ integer │ 1     │ 2      │ 1   │ 3   │ 2    │ 1 (1)       │
│ s      │ text    │ 0     │ 2      │ a   │ b   │      │ a (2)       │
└────────┴─────────┴───────┴────────┴─────┴─────┴──────┴─────────────┘`)],
    [{ csv: "a,b\n1,\n2," }, t(`
┌────────┬─────────┬───────┬────────┬─────┬─────┬──────┬─────────────┐
│ column │ type    │ nulls │ unique │ min │ max │ mean │ most common │
├────────┼─────────┼───────┼────────┼─────┼─────┼──────┼─────────────┤
│ a      │ integer │ 0     │ 2      │ 1   │ 2   │ 1.5  │ 1 (1)       │
│ b      │ empty   │ 2     │ 0      │     │     │      │             │
└────────┴─────────┴───────┴────────┴─────┴─────┴──────┴─────────────┘`)],
  ]),
  csvTool("data.csv-rename-column", "Rename CSV Column", "Give one column a new name.", [field("old", "Column"), field("new", "New name")], (tb, i) => {
    const c = col(tb, i.old);
    if (!String(i.new ?? "").trim()) throw new UserError("Enter the new name");
    return tableCsv({ head: tb.head.map((h, k) => (k === c ? String(i.new) : h)), rows: tb.rows });
  }, [[{ csv: "a,b\n1,2", old: "b", new: "beta" }, "a,beta\n1,2"], [{ csv: "a,b\n1,2", old: "1", new: "x y" }, "x y,b\n1,2"]]),
  csvTool("data.csv-reverse", "Reverse CSV Rows", "Data rows in reverse order (the header stays first).", [], (tb) => tableCsv({ head: tb.head, rows: [...tb.rows].reverse() }), [[{ csv: "a\n1\n2\n3" }, "a\n3\n2\n1"], [{ csv: "a,b" }, "a,b"]]),
  csvTool("data.csv-sample", "Random CSV Sample", "A uniform random sample of N rows, kept in their original order.", [{ name: "n", label: "Rows", kind: "number", value: 10 }, { name: "seed", kind: "number", hint: "optional, for a repeatable sample" }], (tb, i) => {
    const n = Math.max(0, Math.floor(Number(i.n ?? 10))), r = rng(i.seed), keep: number[] = [];
    tb.rows.forEach((_, k) => { if (keep.length < n) keep.push(k); else { const j = Math.floor(r() * (k + 1)); if (j < n) keep[j] = k; } });
    return tableCsv({ head: tb.head, rows: keep.sort((a, b) => a - b).map((k) => tb.rows[k]) });
  }, [
    [{ csv: "a\n1\n2\n3\n4\n5\n6", n: 3, seed: 7 }, (o) => { const r = String(o).split("\n"); return r.length === 4 && r[0] === "a" && r.slice(1).every((x, k, s) => +x >= 1 && +x <= 6 && (k === 0 || +x > +s[k - 1])); }],
    [{ csv: "a\n1\n2", n: 5 }, "a\n1\n2"],
  ]),
  csvTool("data.csv-search", "Filter CSV Rows by Regex", "Keep rows where a column (or any column) matches a regular expression.", [field("column", "Column", "blank = any column"), field("regex", "Regular expression"), { name: "invert", label: "Keep non-matching rows instead", kind: "bool" }, { name: "ignoreCase", label: "Ignore case", kind: "bool", value: true }], (tb, i) => {
    const re = new RegExp(String(i.regex ?? ""), i.ignoreCase === false ? "" : "i"), c = String(i.column ?? "").trim() ? col(tb, i.column) : -1;
    return tableCsv({ head: tb.head, rows: tb.rows.filter((r) => (c < 0 ? r.some((v) => re.test(v)) : re.test(cell(r, c))) !== !!i.invert) });
  }, [
    [{ csv: "name,city\nAnn,Oslo\nBob,Rome\nCy,Osaka", column: "city", regex: "^os" }, "name,city\nAnn,Oslo\nCy,Osaka"],
    [{ csv: "name,city\nAnn,Oslo\nBob,Rome", column: "city", regex: "^r", invert: true, ignoreCase: false }, "name,city\nAnn,Oslo\nBob,Rome"], [{ csv: "name,city\nAnn,Oslo\nBob,Rome", column: "city", regex: "^R", invert: true, ignoreCase: false }, "name,city\nAnn,Oslo"],
    [{ csv: "a,b\nx,1\ny,2", regex: "^2$", invert: true }, "a,b\nx,1"],
  ]),
  csvTool("data.csv-select-columns", "Select CSV Columns", "Keep only the named columns, in the order given.", [field("fields", "Columns", "comma-separated, in the order you want")], (tb, i) => {
    const ix = cols(tb, i.fields);
    if (!ix.length) throw new UserError("Name at least one column");
    return toCsv([ix.map((k) => tb.head[k]), ...tb.rows.map((r) => ix.map((k) => cell(r, k)))]);
  }, [[{ csv: "a,b,c\n1,2,3", fields: "c,a" }, "c,a\n3,1"], [{ csv: "a,b\n1", fields: "b" }, "b\n"]]),
  csvTool("data.csv-slice", "CSV Row Range", "Rows from a start position (0 = first row) for a given count.", [{ name: "start", kind: "number", value: 0 }, { name: "count", kind: "number", value: 10 }], (tb, i) => {
    const s = Math.max(0, Math.floor(Number(i.start ?? 0)));
    return tableCsv({ head: tb.head, rows: tb.rows.slice(s, s + Math.max(0, Math.floor(Number(i.count ?? 10)))) });
  }, [[{ csv: "a\n1\n2\n3\n4", start: 1, count: 2 }, "a\n2\n3"], [{ csv: "a\n1", start: 5, count: 2 }, "a"]]),
  csvTool("data.csv-sort", "Sort CSV", "Sort rows by a column, as text or as numbers (stable).", [field("field", "Column"), { name: "order", kind: "choice", options: SORTS, value: SORTS[0] }], (tb, i) => tableCsv({ head: tb.head, rows: sortRows(tb, col(tb, i.field), String(i.order ?? SORTS[0])) }), [
    [{ csv: "n,v\nb,10\na,9\nc,100", field: "v", order: "number high→low" }, "n,v\nc,100\nb,10\na,9"],
    [{ csv: "n\nitem10\nItem2\nitem1", field: "n" }, "n\nitem1\nItem2\nitem10"],
    [{ csv: "v\n3\nx\n1", field: "v", order: "number low→high" }, "v\n1\n3\nx"],
  ]),
  csvTool("data.csv-stats", "CSV Column Statistics", "Count, mean, standard deviation, percentiles and more for one numeric column.", [field("field", "Column"), field("stats", "Statistics", "e.g. count,mean,stddev,min,p50,p90,max,sum,median,mode,variance,range", "count,mean,stddev,min,p50,p90,max")], (tb, i) => {
    const c = col(tb, i.field), xs = column(tb, c).map(num).filter((x): x is number => x !== undefined);
    if (!xs.length) throw new UserError("{m}", { m: `Column "${tb.head[c]}" has no numbers` });
    const s = stats(xs), out: Record<string, number | null> = {};
    for (const k of String(i.stats || "count,mean,stddev,min,p50,p90,max").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean)) {
      const p = /^p(\d+(\.\d+)?)$/.exec(k);
      if (p) { out[k] = round(percentile(s.sorted, +p[1] / 100)); continue; }
      const counts = new Map<number, number>(); xs.forEach((x) => counts.set(x, (counts.get(x) ?? 0) + 1));
      const v = ({ count: s.count, sum: s.sum, mean: s.mean, stddev: s.stddev, popstddev: s.popStddev, variance: s.variance, min: s.min, max: s.max, median: s.median, range: round(s.max - s.min), mode: [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0], nulls: tb.rows.length - xs.length } as Record<string, number>)[k];
      if (v === undefined) throw new UserError("{m}", { m: `Unknown statistic "${k}"` });
      out[k] = v;
    }
    return out;
  }, [
    [{ csv: "v\n2\n4\n4\n4\n5\n5\n7\n9", field: "v" }, { count: 8, mean: 5, stddev: 2.1380899353, min: 2, p50: 4.5, p90: 7.6, max: 9 }],
    [{ csv: "v\n1\nx\n3", field: "v", stats: "sum,nulls,mode,range" }, { sum: 4, nulls: 1, mode: 1, range: 2 }],
  ]),
  csvTool("data.csv-summary", "CSV Summary", "A short report: rows, columns and, per column, its type, empty cells, distinct values and range.", [], (tb) => {
    const lines = [`${tb.rows.length} rows × ${tb.head.length} columns`, ""];
    for (const p of profile(tb)) lines.push(`${p.column} (${p.type}): ${p.values} values, ${p.nulls} empty, ${p.unique} distinct${p.min !== "" ? `, ${p.min} … ${p.max}` : ""}${p.mean ? `, mean ${p.mean}` : ""}`);
    return lines.join("\n");
  }, [
    [{ csv: "id,name,score\n1,Ann,9.5\n2,Bo,\n3,Ann,7" }, "3 rows × 3 columns\n\nid (integer): 3 values, 0 empty, 3 distinct, 1 … 3, mean 2\nname (text): 3 values, 0 empty, 2 distinct, Ann … Bo\nscore (real): 2 values, 1 empty, 2 distinct, 7 … 9.5, mean 8.25"],
    [{ csv: "a,b" }, "0 rows × 2 columns\n\na (empty): 0 values, 0 empty, 0 distinct\nb (empty): 0 values, 0 empty, 0 distinct"],
  ]),
  csvTool("data.csv-to-json", "CSV to JSON", "CSV rows as a JSON array of objects (numbers and true/false become real values).", [{ name: "types", label: "Detect numbers and booleans", kind: "bool", value: true }], (tb, i) => (i.types === false ? tb.rows.map((r) => Object.fromEntries(tb.head.map((h, k) => [h, cell(r, k)]))) : tableToObjects(tb)), [
    [{ csv: "name,age,ok\nAnn,30,true\nBo,,false" }, [{ name: "Ann", age: 30, ok: true }, { name: "Bo", age: null, ok: false }]],
    [{ csv: "zip\n02139", types: false }, [{ zip: "02139" }]],
  ]),
  csvTool("data.csv-to-markdown", "CSV to Markdown Table", "Render a CSV as a Markdown table.", [], (tb) => markdownTable(tb.head, tb.rows), [
    [{ csv: "a,b\n1,x|y" }, "| a | b |\n| --- | --- |\n| 1 | x\\|y |"], [{ csv: 'a\n"x\ny"' }, "| a |\n| --- |\n| x<br>y |"],
  ]),
  csvTool("data.csv-to-tsv", "CSV to TSV", "Convert CSV to tab-separated values (tabs and line breaks inside cells become spaces).", [], (tb) => [tb.head, ...tb.rows].map((r) => r.map((v) => v.replace(/[\t\r\n]+/g, " ")).join("\t")).join("\n"), [
    [{ csv: 'a,b\n"x, y","1\n2"' }, "a\tb\nx, y\t1 2"], [{ csv: "a,b\n1" }, "a\tb\n1"],
  ]),
  csvTool("data.csv-to-yaml", "CSV to YAML", "CSV rows as a YAML list of mappings.", [], (tb) => toYaml(tableToObjects(tb)), [
    [{ csv: "name,n\nAnn,1\n\"a: b\",2" }, "- name: Ann\n  n: 1\n- name: \"a: b\"\n  n: 2\n"], [{ csv: "a,b,c\n,yes,1.5\nx,-,true" }, '- a: ""\n  b: "yes"\n  c: "1.5"\n- a: x\n  b: "-"\n  c: "true"\n'],
  ]),
  csvTool("data.csv-top", "Top N Rows by Column", "The rows with the largest numbers in a column, biggest first.", [field("field", "Column"), { name: "n", label: "Rows", kind: "number", value: 5 }], (tb, i) => {
    const c = col(tb, i.field);
    return tableCsv({ head: tb.head, rows: tb.rows.filter((r) => num(cell(r, c)) !== undefined).sort((a, b) => num(cell(b, c))! - num(cell(a, c))!).slice(0, Math.max(0, Number(i.n ?? 5))) });
  }, [[{ csv: "n,v\na,5\nb,50\nc,x\nd,7", field: "v", n: 2 }, "n,v\nb,50\nd,7"], [{ csv: "n,v\na,-5\nb,-1\nc,1e3", field: "v", n: 10 }, "n,v\nc,1e3\nb,-1\na,-5"]]),
  csvTool("data.csv-transpose", "Transpose CSV", "Swap rows and columns.", [], (tb) => {
    const all = [tb.head, ...tb.rows], w = Math.max(...all.map((r) => r.length));
    return toCsv(Array.from({ length: w }, (_, c) => all.map((r) => r[c] ?? "")));
  }, [[{ csv: "a,b\n1,2\n3,4" }, "a,1,3\nb,2,4"], [{ csv: "a,b,c\n1" }, "a,1\nb,\nc,"]]),
  tool({
    id: "data.csv-validate", name: "Validate CSV", summary: "Parse the whole file and report rows whose field count differs from the header.", group: "data", in: [CSV],
    run: (i) => {
      let all: string[][];
      try { all = parseCsv(String(i.csv ?? "")); } catch (e) { return { valid: false, errors: [(e as Error).message] }; }
      if (!all.length) return { valid: false, errors: ["The CSV is empty"] };
      const w = all[0].length, errors = all.slice(1).map((r, k) => (r.length !== w ? `Row ${k + 1} has ${r.length} field${r.length === 1 ? "" : "s"}, expected ${w}` : "")).filter(Boolean);
      return errors.length ? { valid: false, errors: errors.slice(0, 100), ...(errors.length > 100 && { more: errors.length - 100 }) } : { valid: true, rows: all.length - 1, columns: w };
    },
    tests: [
      [{ csv: "a,b\n1,2\n3,4" }, { valid: true, rows: 2, columns: 2 }],
      [{ csv: "a,b\n1\n3,4,5" }, { valid: false, errors: ["Row 1 has 1 field, expected 2", "Row 2 has 3 fields, expected 2"] }],
      [{ csv: 'a\n"open' }, { valid: false, errors: ["Unclosed quote at end of CSV"] }],
    ],
  }),
  tool({
    id: "data.tsv-to-csv", name: "TSV to CSV", summary: "Convert tab-separated values to CSV.", group: "data", in: [{ name: "tsv", label: "TSV", kind: "long" }],
    run: (i) => toCsv(String(i.tsv ?? "").replace(/^﻿/, "").split(/\r?\n/).filter((l, k, a) => l !== "" || k < a.length - 1).map((l) => l.split("\t"))),
    tests: [[{ tsv: "a\tb\nx, y\t\"q\"\n" }, 'a,b\n"x, y","""q"""'], [{ tsv: "a\tb\r\n1\t\r\n" }, "a,b\n1,"]],
  }),
  tool({
    id: "data.excel-to-csv", name: "Excel / ODS to CSV", summary: "A sheet of an XLSX, XLS or ODS workbook as CSV (dates come out as ISO dates).", group: "data",
    in: [{ name: "file", label: "Workbook", kind: "file", accept: ".xlsx,.xls,.ods,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.oasis.opendocument.spreadsheet" }, field("sheet", "Sheet", "name or number; blank = first")],
    run: (i) => {
      const sheets = readWorkbook((i.file as Bytes).data), want = String(i.sheet ?? "").trim();
      const sh = !want ? sheets[0] : sheets.find((s) => s.name.toLowerCase() === want.toLowerCase()) ?? (/^\d+$/.test(want) ? sheets[+want - 1] : undefined);
      if (!sh) throw new UserError("{m}", { m: `No sheet "${want}". Sheets: ${sheets.map((s) => s.name).join(", ")}` });
      return toCsv(sh.rows);
    },
    tests: [
      [{ file: file("t.xlsx", writeXlsx([["a", "b"], ["1", "x,y"]])) }, 'a,b\n1,"x,y"'],
      [{ file: file("s.xls", inflateSync(unb64(XLS_FIXTURE))) }, 'name,qty,price,when,ok\nApple,3,1.25,2024-01-15,TRUE\n"Pear, green",10,0.5,2023-12-31,FALSE\nÜnïcödé ✓,,7,,'],
      [{ file: file("s.ods", zipSync({ mimetype: strToU8("application/vnd.oasis.opendocument.spreadsheet"), "content.xml": strToU8('<office:document-content xmlns:office="o" xmlns:table="t" xmlns:text="x"><office:body><office:spreadsheet><table:table table:name="S"><table:table-row><table:table-cell office:value-type="string"><text:p>a<text:s text:c="2"/>b</text:p></table:table-cell><table:table-cell table:number-columns-repeated="2" office:value-type="float" office:value="1.5"/></table:table-row><table:table-row table:number-rows-repeated="3"><table:table-cell table:number-columns-repeated="1000"/></table:table-row><table:table-row><table:table-cell/><table:table-cell office:value-type="date" office:date-value="2024-02-29"/></table:table-row></table:table></office:spreadsheet></office:body></office:document-content>') })) }, "a  b,1.5,1.5\n,,\n,,\n,,\n,2024-02-29,"],
    ],
  }),
  tool({
    id: "csv-chart", name: "CSV Charts", summary: "Draw a bar, line or pie chart from CSV columns (SVG).", group: "data",
    in: [CSV, field("x", "Label column", "blank = first column"), field("y", "Value columns", "comma-separated; blank = all numeric"), { name: "type", kind: "choice", options: ["bar", "line", "pie"], value: "bar" }, field("title", "Title")],
    run: (i) => file("chart.svg", chartSvg(table(String(i.csv ?? "")), String(i.x ?? ""), String(i.y ?? ""), String(i.type ?? "bar"), String(i.title ?? "")), "image/svg+xml"),
    tests: [
      [{ csv: "month,sales,costs\nJan,10,4\nFeb,20,8\nMar,15,9", type: "bar", title: "Q1" }, (o) => { const s = str((o as Bytes).data); return s.startsWith("<svg") && (s.match(/<rect x=/g) ?? []).length === 8 && s.includes(">Q1<") && s.includes(">Feb<"); }],
      [{ csv: "k,v\na,1\nb,3", type: "pie" }, (o) => { const s = str((o as Bytes).data); return (s.match(/<path /g) ?? []).length === 2 && s.includes("a (25%)") && s.includes("b (75%)"); }],
      [{ csv: "k,v\na,1\nb,-2", type: "line" }, (o) => str((o as Bytes).data).includes("<polyline")],
    ],
  }),
  csvTool("csv-cleaner", "CSV Cleaner", "Tidy a CSV: trim spaces, drop empty rows and columns, remove duplicates, tidy the headers.", [
    { name: "trim", label: "Trim spaces", kind: "bool", value: true }, { name: "emptyRows", label: "Drop empty rows", kind: "bool", value: true }, { name: "emptyCols", label: "Drop empty columns", kind: "bool", value: false },
    { name: "dedupe", label: "Remove duplicate rows", kind: "bool", value: false }, { name: "headers", label: "Header names", kind: "choice", options: ["keep", "snake_case", "lowercase", "Title Case"], value: "keep" },
  ], (tb, i) => {
    let head = tb.head, rows = tb.rows.map((r) => head.map((_, k) => cell(r, k)));
    if (i.trim !== false) { head = head.map((h) => h.trim().replace(/\s+/g, " ")); rows = rows.map((r) => r.map((v) => v.trim().replace(/[ \t]+/g, " "))); }
    if (i.emptyRows !== false) rows = rows.filter((r) => r.some((v) => v.trim() !== ""));
    if (i.emptyCols) { const keep = head.map((_, k) => k).filter((k) => rows.some((r) => r[k].trim() !== "")); head = keep.map((k) => head[k]); rows = rows.map((r) => keep.map((k) => r[k])); }
    if (i.dedupe) { const seen = new Set<string>(); rows = rows.filter((r) => { const k = JSON.stringify(r); return seen.has(k) ? false : (seen.add(k), true); }); }
    const style = String(i.headers ?? "keep");
    if (style === "snake_case") head = head.map((h) => h.replace(/[^\x00-\x7f]/g, fold).replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "").toLowerCase());
    else if (style === "lowercase") head = head.map((h) => h.toLowerCase());
    else if (style === "Title Case") head = head.map((h) => h.toLowerCase().replace(/(^|[\s_-])([^\s_-])/g, (m) => m.toUpperCase()));
    return toCsv([head, ...rows]);
  }, [
    [{ csv: " First Name ,Age\n  Ann  , 30\n,\nAnn,30\n", headers: "snake_case", dedupe: true }, "first_name,age\nAnn,30"],
    [{ csv: "a,b,c\n1,,x\n2,,y", emptyCols: true, trim: false }, "a,c\n1,x\n2,y"],
    [{ csv: "Café Größe,ÉtatCode\n1,2", headers: "snake_case" }, "cafe_grosse,etat_code\n1,2"],
  ]),
  csvTool("csv-merge-columns", "Column Merger", "Join several columns into one, with a separator.", [field("fields", "Columns to merge", "comma-separated, in order"), field("separator", "Separator", undefined, " "), field("name", "New column name", "blank = joined names"), { name: "keep", label: "Keep the original columns", kind: "bool" }, { name: "skipEmpty", label: "Skip empty values", kind: "bool", value: true }], (tb, i) => {
    const ix = cols(tb, i.fields);
    if (ix.length < 2) throw new UserError("Name two or more columns to merge");
    const sep = String(i.separator ?? " "), name = String(i.name ?? "").trim() || ix.map((k) => tb.head[k]).join("_"), at = Math.min(...ix);
    const merged = (r: string[]) => ix.map((k) => cell(r, k)).filter((v) => !(i.skipEmpty !== false && v.trim() === "")).join(sep);
    const keep = tb.head.map((_, k) => k).filter((k) => i.keep || !ix.includes(k) || k === at);
    const mk = (r: string[], head: boolean) => keep.flatMap((k) => (k === at ? (i.keep ? [head ? name : merged(r), r[k] ?? ""] : [head ? name : merged(r)]) : [r[k] ?? ""]));
    return toCsv([mk(tb.head, true), ...tb.rows.map((r) => mk(r, false))]);
  }, [
    [{ csv: "first,mid,last,age\nAnn,,Lee,30\nBo,J,Kim,4", fields: "first,mid,last", name: "full name" }, "full name,age\nAnn Lee,30\nBo J Kim,4"],
    [{ csv: "y,m\n2024,05", fields: "y,m", separator: "-", keep: true }, "y_m,y,m\n2024-05,2024,05"],
  ]),
  csvTool("csv-sort-filter", "Sort & Filter Data", "Keep rows that meet a condition, then sort them.", [
    field("filterColumn", "Filter column", "blank = no filter"), { name: "op", label: "Condition", kind: "choice", options: OPS, value: "contains" }, field("value", "Value"),
    field("sortColumn", "Sort by", "blank = keep order"), { name: "order", kind: "choice", options: ["ascending", "descending"], value: "ascending" },
  ], (tb, i) => {
    let rows = tb.rows;
    if (String(i.filterColumn ?? "").trim()) { const c = col(tb, i.filterColumn); rows = rows.filter((r) => holds(cell(r, c), String(i.op ?? "contains"), String(i.value ?? ""))); }
    if (String(i.sortColumn ?? "").trim()) {
      const c = col(tb, i.sortColumn), numeric = rows.every((r) => cell(r, c).trim() === "" || num(cell(r, c)) !== undefined);
      rows = sortRows({ head: tb.head, rows }, c, `${numeric ? "number" : "text"} ${i.order === "descending" ? (numeric ? "high→low" : "Z→A") : numeric ? "low→high" : "A→Z"}`);
    }
    return tableCsv({ head: tb.head, rows });
  }, [
    [{ csv: "name,age,city\nAnn,31,Oslo\nBo,25,Rome\nCy,40,Oslo\nDi,19,Oslo", filterColumn: "city", op: "equals", value: "oslo", sortColumn: "age", order: "descending" }, "name,age,city\nCy,40,Oslo\nAnn,31,Oslo\nDi,19,Oslo"],
    [{ csv: "n,v\na,10\nb,9\nc,100", filterColumn: "v", op: ">=", value: "10" }, "n,v\na,10\nc,100"],
  ]),
  csvTool("csv-split-column", "Column Splitter", "Split one column into several at a separator.", [field("column", "Column"), field("separator", "Separator", undefined, ","), field("names", "New column names", "comma-separated; blank = column_1, column_2…"), { name: "keep", label: "Keep the original column", kind: "bool" }], (tb, i) => {
    const c = col(tb, i.column), sep = String(i.separator ?? ",") || ",", parts = tb.rows.map((r) => cell(r, c).split(sep).map((s) => s.trim()));
    const n = Math.max(1, ...parts.map((p) => p.length)), given = String(i.names ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    const names = Array.from({ length: n }, (_, k) => given[k] ?? `${tb.head[c]}_${k + 1}`);
    const mk = (r: string[], extra: string[]) => r.flatMap((v, k) => (k === c ? (i.keep ? [v, ...extra] : extra) : [v]));
    return toCsv([mk(tb.head, names), ...tb.rows.map((r, k) => mk(tb.head.map((_, x) => cell(r, x)), names.map((_, j) => parts[k][j] ?? "")))]);
  }, [
    [{ csv: "id,name\n1,\"Lee, Ann\"\n2,Kim", column: "name", separator: ",", names: "last,first" }, "id,last,first\n1,Lee,Ann\n2,Kim,"],
    [{ csv: "d\n2024-05-01", column: "d", separator: "-", keep: true }, "d,d_1,d_2,d_3\n2024-05-01,2024,05,01"],
  ]),
  tool({
    id: "csv-studio", name: "CSV Studio", summary: "Turn a CSV into JSON, TSV, Markdown, YAML, an HTML table, XML, SQL or a text table.", group: "data",
    in: [CSV, { name: "to", label: "Convert to", kind: "choice", options: ["json", "tsv", "markdown", "yaml", "html", "xml", "sql", "text table"], value: "json" }],
    run: (i) => {
      const tb = table(String(i.csv ?? "")), objs = tableToObjects(tb);
      const x = (s: string) => escText(s).replace(/"/g, "&quot;"), tag = (h: string) => { const n = h.replace(/[^-\w.]/g, "_"); return /^[A-Za-z_]/.test(n) ? n : `_${n}`; };
      switch (i.to) {
        case "tsv": return [tb.head, ...tb.rows].map((r) => r.map((v) => v.replace(/[\t\r\n]+/g, " ")).join("\t")).join("\n");
        case "markdown": return markdownTable(tb.head, tb.rows);
        case "yaml": return toYaml(objs);
        case "html": return `<table>\n  <thead>\n    <tr>${tb.head.map((h) => `<th>${x(h)}</th>`).join("")}</tr>\n  </thead>\n  <tbody>\n${tb.rows.map((r) => `    <tr>${tb.head.map((_, k) => `<td>${x(cell(r, k))}</td>`).join("")}</tr>`).join("\n")}\n  </tbody>\n</table>`;
        case "xml": return `<?xml version="1.0" encoding="UTF-8"?>\n<rows>\n${tb.rows.map((r) => `  <row>${tb.head.map((h, k) => `<${tag(h)}>${x(cell(r, k))}</${tag(h)}>`).join("")}</row>`).join("\n")}\n</rows>\n`;
        case "sql": { const s = tb.head.map((_, k) => colType(column(tb, k))); return tb.rows.map((r) => `INSERT INTO data (${tb.head.map((h) => `"${h.replace(/"/g, '""')}"`).join(", ")}) VALUES (${r.map((v, k) => (v === "" ? "NULL" : s[k] === "integer" || s[k] === "real" ? v : `'${v.replace(/'/g, "''")}'`)).join(", ")});`).join("\n"); }
        case "text table": return prettyTable(tb.head, tb.rows);
        default: return objs;
      }
    },
    tests: [
      [{ csv: "a,b\n1,x<y", to: "html" }, "<table>\n  <thead>\n    <tr><th>a</th><th>b</th></tr>\n  </thead>\n  <tbody>\n    <tr><td>1</td><td>x&lt;y</td></tr>\n  </tbody>\n</table>"],
      [{ csv: "a,b\n1,x", to: "json" }, [{ a: 1, b: "x" }]],
      [{ csv: "first name,n\nO'Neil,2", to: "sql" }, `INSERT INTO data ("first name", "n") VALUES ('O''Neil', 2);`],
      [{ csv: "a b,c\n1,2", to: "xml" }, '<?xml version="1.0" encoding="UTF-8"?>\n<rows>\n  <row><a_b>1</a_b><c>2</c></row>\n</rows>\n'],
    ],
  }),
  tool({
    id: "mock-csv", name: "Mock CSV Generator", summary: "Make a CSV of realistic fake rows from a list of fields (name:type).", group: "data",
    in: [{ name: "fields", kind: "long", value: "id:id, name:name, email:email, age:int(18-90), city:city, joined:date, active:bool", hint: "name:type, e.g. price:float(1-99), status:pick(new|done)" }, { name: "rows", kind: "number", value: 10 }, { name: "seed", kind: "number", hint: "optional, for repeatable data" }],
    run: (i) => { const m = mockRows(String(i.fields ?? ""), Number(i.rows ?? 10), i.seed); return toCsv([m.head, ...m.rows]); },
    tests: [
      [{ fields: "id:id, n:int(5-5), tag:pick(x), c:const(hi)", rows: 3 }, "id,n,tag,c\n1,5,x,hi\n2,5,x,hi\n3,5,x,hi"],
      [{ fields: "name:name, email:email, d:date(2024-01-01..2024-01-31), p:float(1-2)", rows: 50, seed: 1 }, (o) => { const tb = table(String(o)); return tb.rows.length === 50 && tb.rows.every((r) => /^\S+ \S+$/.test(r[0]) && /^[a-z]+\.[a-z]+\d+@example\.com$/.test(r[1]) && /^2024-01-(0[1-9]|[12]\d|3[01])$/.test(r[2]) && +r[3] >= 1 && +r[3] <= 2); }],  // error-ok: a regex test or fixed label, not an error message
      [{ fields: "a:name, b:uuid", rows: 2, seed: 42 }, (o) => { const m = mockRows("a:name, b:uuid", 2, 42); return o === toCsv([m.head, ...m.rows]); }],
      [{ fields: "b:uuid", rows: 1 }, (o) => /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(String(o).split("\n")[1])],
    ],
  }),
  tool({
    id: "standard-deviation--jellykit", name: "Standard Deviation Calculator", summary: "Mean, variance and standard deviation (sample and population) of a list of numbers.", group: "data",
    in: [{ name: "numbers", kind: "long", hint: "separated by commas, spaces or new lines" }],
    run: (i) => {
      const xs = String(i.numbers ?? "").split(/[\s,;]+/).filter(Boolean).map((v) => { const n = num(v); if (n === undefined) throw new UserError("{m}", { m: `"${v}" is not a number` }); return n; });
      if (!xs.length) throw new UserError("Enter some numbers");
      const s = stats(xs);
      return { count: s.count, sum: s.sum, mean: s.mean, sampleVariance: s.variance, sampleStdDev: s.stddev, populationVariance: s.popVariance, populationStdDev: s.popStddev, min: s.min, max: s.max };
    },
    tests: [
      [{ numbers: "2, 4, 4, 4, 5, 5, 7, 9" }, { count: 8, sum: 40, mean: 5, sampleVariance: 4.57142857143, sampleStdDev: 2.1380899353, populationVariance: 4, populationStdDev: 2, min: 2, max: 9 }],
      [{ numbers: "10" }, { count: 1, sum: 10, mean: 10, sampleVariance: 0, sampleStdDev: 0, populationVariance: 0, populationStdDev: 0, min: 10, max: 10 }],
    ],
  }),
  tool({
    id: "export-spreadsheet-compatible-data", name: "Export spreadsheet-compatible data", summary: "Turn CSV, TSV or a JSON array into an Excel workbook (.xlsx) or an Excel-friendly CSV.", group: "data",
    in: [{ name: "data", kind: "long", hint: "CSV, TSV or a JSON array of objects" }, { name: "format", kind: "choice", options: ["xlsx", "csv for Excel"], value: "xlsx" }, field("name", "File name", undefined, "data")],
    run: (i) => {
      const rows = anyRows(String(i.data ?? "")), base = String(i.name ?? "data").trim() || "data";
      if (!rows.length) throw new UserError("No data");
      if (i.format === "csv for Excel") return file(`${base}.csv`, "﻿" + rows.map((r) => r.map((v) => csvCell(v)).join(",")).join("\r\n") + "\r\n", "text/csv");
      return file(`${base}.xlsx`, writeXlsx(rows, base), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    },
    tests: [
      [{ data: '[{"a":1,"b":"x"},{"a":2,"c":true}]' }, (o) => { const b = o as Bytes; return b.name === "data.xlsx" && JSON.stringify(readWorkbook(b.data)[0].rows) === JSON.stringify([["a", "b", "c"], ["1", "x", ""], ["2", "", "TRUE"]]); }],
      [{ data: "a\tb\n1\tx,y", format: "csv for Excel", name: "out" }, (o) => { const b = o as Bytes; return b.name === "out.csv" && b.data[0] === 0xef && b.data[1] === 0xbb && b.data[2] === 0xbf && str(b.data) === 'a,b\r\n1,"x,y"\r\n'; }],
    ],
  }),
];
