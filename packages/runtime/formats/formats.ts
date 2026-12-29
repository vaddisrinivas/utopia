// The file formats rivals use, one registry keyed by format id: `read` turns a file into the rows `toImport` maps onto a list's fields, `write` turns a list's rows back into a file.
// Pure and sync, so a formula can call them (`readFile`, `writeFile` in packages/runtime/functions.ts). A binary file (FIT) goes in and out as base64 text.
// Standards: vCard RFC 6350 and iCalendar RFC 5545 (ical.js), GPX 1.1 (fast-xml-parser), FIT (fit-file-parser), schema.org/Recipe JSON-LD, YAML front matter (yaml).
import { ICAL } from "@utopia/blocks/ical";
import { amountText } from "@utopia/util/decimal";
import { lazyLib } from "@utopia/util/lazyLib";
import { XMLBuilder, XMLParser } from "fast-xml-parser";
import { parse as yamlParse, stringify as yamlStringify } from "yaml";
import { asList as arr, asObj as obj, asText as str } from "@utopia/util/obj";
export type ImportRow = Record<string, unknown>;
import { readIcs, writeIcs } from "@utopia/blocks/calendar";
import { b64 as toBase64, unb64 as fromBase64 } from "@utopia/util/bytes";
import { parseCsv, toCsv } from "@utopia/blocks/csvText";
import { parseCsvRows } from "./csv";
import { ankiText } from "./apkg";
import { MORE } from "./more";

const fitLib = lazyLib(() => import("fit-file-parser")); // 0.5 MB, only for .fit files: loaded after Home or at the first one (ADR 0063)

type Row = Record<string, unknown>;
export type Format = { id: string; label: string; ext: string; mime: string; binary?: boolean; read: (data: string | Uint8Array) => ImportRow[]; write?: (rows: Row[]) => string | Uint8Array };

const text = (d: string | Uint8Array) => (typeof d === "string" ? d : new TextDecoder().decode(d)).replace(/^﻿/, "");
const one = (l: unknown[]) => (l.length > 1 ? l : l[0]); // one value stays a value, several stay a list
const words = (v: unknown) => str(Array.isArray(v) ? v.join(" ") : v).split(/[\s,]+/).filter(Boolean);
const clean = (r: Row): Row => Object.fromEntries(Object.entries(r).filter(([, v]) => v !== "" && v != null && !(Array.isArray(v) && !v.length)));
const csv = (v: unknown) => str(v).split(/,\s*/).filter(Boolean);
const km = (a: number[], b: number[]) => { const r = (x: number) => (x * Math.PI) / 180, h = Math.sin(r(b[1] - a[1]) / 2) ** 2 + Math.cos(r(a[1])) * Math.cos(r(b[1])) * Math.sin(r(b[0] - a[0]) / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); };
const lineKm = (c: number[][]) => Math.round(c.slice(1).reduce((s, p, i) => s + km(c[i], p), 0) * 100) / 100;
const col = (r: Row, k: string) => str(r[k] ?? r[k.toLowerCase()]);
const csvOut = (head: string[], rows: Row[], f: (r: Row) => unknown[]) => toCsv([head, ...rows.map(f)]);

// --- vCard (contacts) ---
// vCard 2.1 (old Android, Outlook) made readable to ical.js: quoted-printable decoded and re-escaped, a bare parameter named
const v21 = (s: string) => !/^VERSION:2\.1/im.test(s) ? s : s.replace(/^([^:\r\n]*QUOTED-PRINTABLE[^:\r\n]*):((?:.*=\r?\n)*.*)$/gim, (_, head: string, value: string) => {
  const utf = new TextDecoder(), latin = !/CHARSET=(?!UTF-8)/i.test(head) ? null : (b: Uint8Array) => String.fromCharCode(...b);
  const whole = !/(^|\.)(N|ADR|ORG)[;:]/i.test(`${head}:`), part = (v: string) => v.replace(/\\;/g, ";").replace(/(?:=[0-9A-F]{2})+/gi, (run) => (latin ?? ((b: Uint8Array) => utf.decode(b)))(Uint8Array.from(run.slice(1).split("="), (h) => parseInt(h, 16)))).replace(whole ? /[\\,]/g : /[\\;,]/g, "\\$&").replace(/\r?\n/g, "\\n");
  return `${head}:${value.replace(/=\r?\n/g, "").split(whole ? /$^/ : /(?<!\\);/).map(part).join(";")}`;
}).replace(/^[^:\r\n]+:/gm, (head) => head.replace(/;([^;=:]+)(?=[;:])/g, (_, v: string) => `;${/^(QUOTED-PRINTABLE|BASE64|B)$/i.test(v) ? "ENCODING" : "TYPE"}=${v}`));
const vcard: Format = {
  id: "vcard", label: "vCard", ext: "vcf", mime: "text/vcard",
  read: (d) => {
    const j = ICAL.parse(v21(text(d))), cards = (Array.isArray(j[0]) ? j : [j]) as unknown[][];
    return cards.filter((c) => c[0] === "vcard").map((c) => {
      const v = new ICAL.Component(c as never), all = (n: string) => v.getAllProperties(n).map((p) => str(p.getFirstValue())).filter(Boolean);
      const adr = v.getAllProperties("adr").map((p) => arr(p.getFirstValue()).map(str).filter(Boolean).join(", "));
      return clean({ externalId: v.getFirstPropertyValue("uid"), title: v.getFirstPropertyValue("fn") || arr(v.getFirstPropertyValue("n")).slice(0, 2).reverse().filter(Boolean).join(" "), phone: one(all("tel")), email: one(all("email")), org: one(arr(v.getFirstPropertyValue("org")).map(str)), role: v.getFirstPropertyValue("title"), birthday: str(v.getFirstPropertyValue("bday")), address: one(adr), url: one(all("url")), notes: v.getFirstPropertyValue("note"), labels: v.getAllProperties("categories").flatMap((p) => p.getValues().flatMap((s) => str(s).split(","))).filter(Boolean) });
    });
  },
  write: (rows) => rows.map((r) => {
    const p: unknown[][] = [["version", {}, "text", "4.0"], ["fn", {}, "text", str(r.title ?? r.name)]];
    const add = (n: string, v: unknown, type = "text") => arr(v).forEach((x) => x !== "" && p.push([n, {}, type, str(x)]));
    add("tel", r.phone, "uri"); add("email", r.email); add("org", r.org); add("title", r.role); add("bday", r.birthday, "date-and-or-time"); add("adr", r.address); add("url", r.url, "uri"); add("note", r.notes ?? r.text); add("uid", r.id ?? r.externalId);
    if (arr(r.labels).length) p.push(["categories", {}, "text", ...arr(r.labels).map(str)]);
    return ICAL.stringify(["vcard", p, []] as never).trim();
  }).join("\r\n") + "\r\n",
};

// --- iCalendar (the calendar engine already reads and writes it) ---
const ical: Format = { id: "ical", label: "iCalendar", ext: "ics", mime: "text/calendar", read: (d) => readIcs(text(d)).map((e) => clean({ ...e, externalId: e.uid })), write: (rows) => writeIcs(rows.map((r) => ({ ...r, uid: r.uid ?? r.externalId }))) };

// --- GPX 1.1 (routes and waypoints) ---
const xml = new XMLParser({ htmlEntities: true, parseTagValue: false, ignoreAttributes: false, attributeNamePrefix: "@_", isArray: (n) => ["wpt", "trk", "trkseg", "trkpt", "rte", "rtept"].includes(n) });
const pt = (p: Row) => [Number(p["@_lon"]), Number(p["@_lat"]), ...(p.ele != null ? [Number(p.ele)] : [])];
const gpx: Format = {
  id: "gpx", label: "GPX", ext: "gpx", mime: "application/gpx+xml",
  read: (d) => {
    const g = obj(obj(xml.parse(text(d))).gpx);
    const line = (kind: string, o: Row, pts: Row[]) => {
      const c = pts.map(pt), times = pts.map((p) => str(p.time));
      return clean({ kind, title: o.name, notes: o.desc ?? o.cmt, date: times[0], track: { type: "LineString", coordinates: c }, times: times.every(Boolean) ? times : "", distance: lineKm(c), minutes: times[0] && times.at(-1) ? Math.round((Date.parse(times.at(-1)!) - Date.parse(times[0])) / 6e4) : "" });
    };
    return [
      ...arr(g.trk).map((t) => line("track", obj(t), arr(obj(t).trkseg).flatMap((s) => arr(obj(s).trkpt).map(obj)))),
      ...arr(g.rte).map((t) => line("route", obj(t), arr(obj(t).rtept).map(obj))),
      ...arr(g.wpt).map((w) => clean({ kind: "waypoint", title: obj(w).name, notes: obj(w).desc ?? obj(w).cmt, date: obj(w).time, lat: Number(obj(w)["@_lat"]), lon: Number(obj(w)["@_lon"]), ele: obj(w).ele == null ? "" : Number(obj(w).ele) })),
    ];
  },
  write: (rows) => {
    const trk = rows.filter((r) => obj(r.track).type === "LineString").map((r) => {
      const c = arr(obj(r.track).coordinates) as number[][], t = arr(r.times);
      return { name: r.title ?? r.name, desc: r.notes, trkseg: { trkpt: c.map((p, i) => ({ "@_lat": p[1], "@_lon": p[0], ...(p[2] != null ? { ele: p[2] } : {}), ...(t[i] ? { time: t[i] } : {}) })) } };
    });
    const wpt = rows.filter((r) => r.lat != null && r.lon != null && r.lat !== "").map((r) => ({ "@_lat": Number(r.lat), "@_lon": Number(r.lon), ...(r.ele != null && r.ele !== "" ? { ele: Number(r.ele) } : {}), name: r.title ?? r.name, ...(r.notes ? { desc: r.notes } : {}), ...(r.date ? { time: r.date } : {}) }));
    return new XMLBuilder({ ignoreAttributes: false, attributeNamePrefix: "@_", format: true, suppressEmptyNode: true }).build({ "?xml": { "@_version": "1.0", "@_encoding": "UTF-8" }, gpx: { "@_version": "1.1", "@_creator": "Utopia", "@_xmlns": "http://www.topografix.com/GPX/1/1", wpt, trk } });
  },
};

// --- FIT (Garmin activity files; binary, so base64 as text) ---
const SEMI = 2 ** 31 / 180, F = (number: number, size: number, baseType: number, value: number) => ({ number, size, baseType, value });
const fit: Format = {
  id: "fit", label: "FIT", ext: "fit", mime: "application/vnd.ant.fit", binary: true,
  read: (d) => {
    const bytes = typeof d === "string" ? fromBase64(d) : d;
    let out: ImportRow[] = [], failed = "";
    const FitParser = fitLib.use().default;
    new FitParser({ mode: "list" }).parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, (e, data) => {
      if (e) return void (failed = String(e));
      const recs = arr(obj(data).records ?? obj(obj(data).messages).record).map(obj).filter((r) => r.position_lat != null), s = obj(arr(obj(data).sessions ?? obj(obj(data).messages).session)[0]);
      const c = recs.map((r) => [Number(r.position_long), Number(r.position_lat), ...(r.altitude != null ? [Number(r.altitude)] : [])]), times = recs.map((r) => new Date(r.timestamp as string).toISOString());
      const dist = s.total_distance != null ? Math.round(Number(s.total_distance) / 10) / 100 : lineKm(c); // the parser gives metres, like the altitude
      out = [clean({ kind: "track", title: str(s.sport || "activity"), date: times[0] ?? (s.start_time ? new Date(s.start_time as string).toISOString() : ""), distance: dist, minutes: Math.round(Number(s.total_timer_time ?? s.total_elapsed_time ?? (times.length > 1 ? (Date.parse(times.at(-1)!) - Date.parse(times[0])) / 1000 : 0)) / 60), heartRate: s.avg_heart_rate, calories: s.total_calories, track: { type: "LineString", coordinates: c }, times })];
    });
    if (failed) throw new Error(failed);
    return out;
  },
  write: (rows) => {
    const { FitEncoder } = fitLib.use(), e = new FitEncoder();
    for (const r of rows) {
      const c = arr(obj(r.track).coordinates) as number[][], t = arr(r.times).map((x) => Date.parse(str(x))), t0 = Date.parse(str(r.date)) || t[0] || Date.now();
      c.forEach((p, i) => e.writeMessage(20, [F(253, 4, 134, FitEncoder.toFitTimestamp(new Date(Number.isNaN(t[i]) || t[i] == null ? t0 + i * 1000 : t[i]))), F(0, 4, 133, Math.round(p[1] * SEMI)), F(1, 4, 133, Math.round(p[0] * SEMI)), ...(p[2] != null ? [F(2, 2, 132, Math.max(0, Math.round((p[2] + 500) * 5)))] : [])]));
    }
    return e.close();
  },
};

// --- Markdown with YAML front matter (Obsidian, Bear, Logseq): one note per document, documents on a form-feed line ---
const SPLIT = /\n\f\n/;
const markdown: Format = {
  id: "markdown", label: "Markdown", ext: "md", mime: "text/markdown",
  read: (d) => text(d).split(SPLIT).filter((s) => s.trim()).map((doc) => {
    const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(doc);
    let front: Row = {};
    if (m) { try { front = obj(yamlParse(m[1])); } catch { /* not YAML: left in the text */ } }
    const body = (m && Object.keys(front).length ? m[2] : doc).trim(), head = /^#[ \t]+(.+)/.exec(body); // only a first line is the title; code is not text to take tags from
    const { tags, tag, ...rest } = front;
    return clean({ ...rest, title: front.title ?? head?.[1]?.trim(), text: head && !front.title ? body.replace(head[0], "").trim() : body, labels: [...(Array.isArray(tags) ? tags.map((x) => str(x).replace(/^#/, "")).filter(Boolean) : words(tags)), ...words(tag), ...[...body.replace(/```[\s\S]*?```|`[^`\n]*`/g, " ").matchAll(/(?:^|\s)#([\p{L}\d_/-]+)/gu)].map((x) => x[1])].filter((x, i, a) => a.indexOf(x) === i) });
  }),
  write: (rows) => rows.map((r) => {
    const { id: _i, title, text: t, body, notes, labels, $raw: _r, ...rest } = r, said = [t, body, notes].map(str).filter((x) => x.trim()), front = clean({ title, tags: arr(labels), ...rest, ...(str(notes).trim() && said[0] !== str(notes) && { notes }) });
    return `---\n${yamlStringify(front, { lineWidth: 0 })}---\n\n${said[0] ?? ""}\n`;
  }).join("\n\f\n"),
};

// --- Trello board JSON and Linear issue JSON ---
const trello: Format = {
  id: "trello", label: "Trello", ext: "json", mime: "application/json",
  read: (d) => {
    const b = obj(JSON.parse(text(d))), lists = new Map(arr(b.lists).map((l) => [str(obj(l).id), str(obj(l).name)])), checks = arr(b.checklists).map(obj);
    return arr(b.cards).map(obj).map((c) => clean({ externalId: c.id, title: c.name, notes: c.desc, due: c.due, done: c.dueComplete === true, list: lists.get(str(c.idList)), labels: arr(c.labels).map((l) => str(obj(l).name) || str(obj(l).color)).filter(Boolean), url: c.shortUrl ?? c.url, archived: c.closed === true || "", subtasks: checks.filter((k) => k.idCard === c.id).flatMap((k) => arr(k.checkItems).map((i) => str(obj(i).name))) }));
  },
  write: (rows) => {
    const names = [...new Set(rows.map((r) => str(r.list ?? r.status ?? "To do")))], id = (n: string) => `l${names.indexOf(n) + 1}`;
    return JSON.stringify({ name: "Utopia export", lists: names.map((n) => ({ id: id(n), name: n, closed: false })), cards: rows.map((r) => ({ id: str(r.id), name: str(r.title ?? r.name), desc: str(r.notes ?? r.text), due: r.due || null, dueComplete: r.done === true, idList: id(str(r.list ?? r.status ?? "To do")), labels: arr(r.labels).map((n) => ({ name: str(n) })), closed: false })) }, null, 2);
  },
};
const linear: Format = {
  id: "linear", label: "Linear", ext: "json", mime: "application/json",
  read: (d) => {
    const root = JSON.parse(text(d)), j = obj(root), nodes = Array.isArray(root) ? root : arr(obj(obj(j.data).issues ?? j.issues).nodes ?? j.nodes ?? j.issues);
    return nodes.map(obj).map((i) => clean({ externalId: i.identifier ?? i.id, title: i.title, notes: i.description, status: obj(i.state).name ?? i.state, priority: i.priority, assignee: obj(i.assignee).name ?? i.assignee, due: i.dueDate, created: i.createdAt, done: !!i.completedAt, project: obj(i.project).name, labels: arr(obj(i.labels).nodes ?? i.labels).map((l) => str(obj(l).name ?? l)), url: i.url }));
  },
  write: (rows) => JSON.stringify({ issues: { nodes: rows.map((r) => ({ identifier: str(r.id), title: str(r.title ?? r.name), description: str(r.notes ?? r.text), priority: Number(r.priority) || 0, state: { name: str(r.status ?? (r.done ? "Done" : "Todo")) }, dueDate: r.due || null, labels: { nodes: arr(r.labels).map((n) => ({ name: str(n) })) } })) } }, null, 2),
};

// --- Anki text export (tab separated, `#` directives), Goodreads and Letterboxd CSV ---
const anki: Format = {
  id: "anki", label: "Anki", ext: "txt", mime: "text/tab-separated-values",
  read: (d) => {
    const lines = text(d).split(/\r?\n/), body = lines.findIndex((l) => !/^#(separator|html|tags|columns|notetype|deck|if matches|(tags|deck|notetype|guid) column):/i.test(l)), dir = lines.slice(0, body < 0 ? lines.length : body).join("\n"), sep = /#separator:(\S+)/i.exec(dir)?.[1].toLowerCase() ?? "tab", html = /#html:true/i.test(dir);
    // Anki says in the header which columns are not the note's fields; front and back are the first two that are left
    const at = (k: string) => Number(new RegExp(`#${k} column:(\\d+)`).exec(dir)?.[1] ?? 0), tagCol = at("tags"), deckCol = at("deck"), guidCol = at("guid"), meta = [tagCol, deckCol, guidCol, at("notetype")];
    return parseCsv(lines.slice(body < 0 ? lines.length : body).join("\n"), ({ tab: "\t", semicolon: ";", comma: ",", space: " ", colon: ":", pipe: "|" } as Record<string, string>)[sep] ?? sep[0]).filter((r) => r.some(Boolean)).map((r) => {
      const [front, back] = r.filter((_, i) => !meta.includes(i + 1)).map((v) => (html ? ankiText(v) : v));
      return clean({ externalId: r[guidCol - 1], deck: r[deckCol - 1], front, back, labels: tagCol ? words(r[tagCol - 1]) : [] });
    });
  },
  write: (rows) => `#separator:tab\n#html:false\n#tags column:3\n${toCsv(rows.map((r) => [r.front ?? r.title ?? r.question, r.back ?? r.text ?? r.answer, arr(r.labels).join(" ")]), "\t")}\n`,
};
const GOODREADS = ["Book Id", "Title", "Author", "ISBN13", "My Rating", "Number of Pages", "Year Published", "Date Read", "Date Added", "Bookshelves", "Exclusive Shelf", "My Review"];
const goodreads: Format = {
  id: "goodreads", label: "Goodreads", ext: "csv", mime: "text/csv",
  read: (d) => parseCsvRows(text(d)).map((r) => clean({ externalId: r["Book Id"], title: r.Title, author: r.Author, isbn: str(r.ISBN13).replace(/[="]/g, ""), rating: Number(amountText(r["My Rating"]) ?? 0) || "", pages: Number(amountText(r["Number of Pages"]) ?? 0) || "", year: Number(r["Year Published"]) || "", finished: str(r["Date Read"]).replace(/\//g, "-"), added: str(r["Date Added"]).replace(/\//g, "-"), status: r["Exclusive Shelf"], labels: csv(r.Bookshelves), notes: r["My Review"] })),
  write: (rows) => csvOut(GOODREADS, rows, (r) => [r.externalId ?? r.id, r.title, r.author, r.isbn, r.rating, r.pages, r.year, r.finished, r.added, arr(r.labels).join(", "), r.status, r.notes]),
};
const LETTERBOXD = ["Date", "Name", "Year", "Letterboxd URI", "Rating", "Rewatch", "Tags", "Watched Date"];
const letterboxd: Format = {
  id: "letterboxd", label: "Letterboxd", ext: "csv", mime: "text/csv",
  read: (d) => parseCsvRows(text(d)).map((r) => clean({ externalId: r["Letterboxd URI"], title: r.Name, year: Number(r.Year) || "", rating: Number(amountText(r.Rating) ?? 0) || "", watched: r["Watched Date"] ?? r.Date, rewatch: col(r, "Rewatch") === "Yes" || "", labels: csv(r.Tags), url: r["Letterboxd URI"] })),
  write: (rows) => csvOut(LETTERBOXD, rows, (r) => [r.added ?? r.watched, r.title, r.year, r.url, r.rating, r.rewatch ? "Yes" : "", arr(r.labels).join(", "), r.watched]),
};

// --- schema.org/Recipe as JSON-LD, bare or inside a web page's <script type="application/ld+json"> ---
const mins = (v: unknown) => { const m = /^P(?:\d+Y(?:\d+M)?|0+M(?=.*T))?(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/.exec(str(v)); return m ? Number(m[1] ?? 0) * 1440 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : 0; };
const steps = (v: unknown): string[] => arr(v).flatMap((s) => (typeof s === "string" ? s.split(/\n+/) : obj(s).itemListElement ? steps(obj(s).itemListElement) : [str(obj(s).text ?? obj(s).name)])).map((s) => s.trim()).filter(Boolean);
const recipe: Format = {
  id: "recipe", label: "Recipe", ext: "json", mime: "application/ld+json",
  read: (d) => {
    const t = text(d), blocks = t.trimStart().startsWith("<") ? [...t.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]) : [t];
    const found = (v: unknown): Row[] => arr(v).map(obj).flatMap((n) => [...(arr(n["@type"]).includes("Recipe") ? [n] : []), ...found(n["@graph"])]);
    return blocks.flatMap((b) => { try { return found(JSON.parse(b, (_, v) => (typeof v === "string" && /&#?\w+;/.test(v) ? ankiText(v) : v))); } catch { return []; } }).map((r) => clean({ title: r.name, notes: r.description, ingredients: arr(r.recipeIngredient).map(str), steps: steps(r.recipeInstructions), minutes: mins(r.totalTime) || mins(r.cookTime) + mins(r.prepTime) || "", servings: str(arr(r.recipeYield)[0]), author: str(obj(arr(r.author)[0]).name ?? arr(r.author)[0]), category: str(arr(r.recipeCategory)[0]), labels: csv(r.keywords), image: str(arr(obj(arr(r.image)[0]).url ?? arr(r.image)[0])[0]), url: r.url ?? r["@id"], calories: obj(r.nutrition).calories }));
  },
  write: (rows) => JSON.stringify(rows.map((r) => ({ "@context": "https://schema.org", "@type": "Recipe", name: str(r.title ?? r.name), description: str(r.notes), recipeIngredient: arr(r.ingredients).map(str), recipeInstructions: arr(r.steps).map((s) => ({ "@type": "HowToStep", text: str(s) })), ...(r.minutes ? { totalTime: `PT${Number(r.minutes)}M` } : {}), ...(r.servings ? { recipeYield: str(r.servings) } : {}), ...(r.author ? { author: { "@type": "Person", name: str(r.author) } } : {}), ...(r.url ? { url: str(r.url) } : {}), ...(arr(r.labels).length ? { keywords: arr(r.labels).join(", ") } : {}) })), null, 2),
};

/** Every format, keyed by id. Add one by adding an entry; `readFile` and `writeFile` (formulas) and Settings › Import read this. */
export const FORMATS: Record<string, Format> = Object.fromEntries([vcard, ical, gpx, fit, markdown, trello, linear, anki, goodreads, letterboxd, recipe, ...MORE].map((f) => [f.id, f]));

/** A file's text (or base64 for a binary format) as rows. */
export function readFile(format: string, data: string): ImportRow[] {
  const f = FORMATS[format];
  if (!f) throw new Error(`Unknown format ${format}`);
  return f.read(data);
}
/** Rows as a file's text (base64 for a binary format). */
export function writeFile(format: string, rows: Row[]): string {
  const f = FORMATS[format];
  if (!f?.write) throw new Error(`Cannot write ${format}`);
  const out = f.write(rows);
  return typeof out === "string" ? out : toBase64(out);
}
