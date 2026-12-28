// Read-only publishing (docs/design/publish.md, task N10): a list's data, by consent, as a web page, an RSS feed, an ICS calendar
// (event lists only) and a JSON link. Pure: the device pushes a Published payload to the relay (scripts/relay.mts), which renders
// these formats on GET. Nothing here reaches back into an app or writes anything; the data flows one way, outward.

/** What the device pushes for one published list. Plain data, meant to be public: no key, nothing sealed. */
export type Published = {
  title: string; // the list's name, shown and used as the feed/page title
  type?: string; // a shared type name (types.ts), e.g. "event"; ICS is offered only for "event"
  updated: number; // ms since epoch of the last push, for lastBuildDate / Last-Modified
  fields: Record<string, string>; // field name → its kind (text, longtext, date, bool, choice), so rendering is generic
  items: Record<string, unknown>[]; // each row, with its `id` and the list's fields
  formats: Formats; // which of the four this list serves right now; turning one off stops serving it
};
export type Format = "page" | "rss" | "ics" | "json";
export type Formats = Partial<Record<Format, boolean>>;

const kindsOf = (p: Published, want: string) => Object.keys(p.fields).filter((f) => p.fields[f] === want);
/** The field to show as an item's title: a text field (preferring title/name/summary), else the first field, else the id. */
const titleField = (p: Published) => kindsOf(p, "text").sort((a, b) => rank(b) - rank(a))[0] ?? Object.keys(p.fields)[0];
const rank = (f: string) => (/^(title|name|summary|label)$/i.test(f) ? 2 : 1);
/** The body field: a longtext (preferring notes/body/description), else "". */
const bodyField = (p: Published) => kindsOf(p, "longtext").sort((a, b) => (/^(notes|body|description|detail)/i.test(b) ? 1 : 0) - (/^(notes|body|description|detail)/i.test(a) ? 1 : 0))[0];
/** The date field for an event: start, else the first date field. */
const dateField = (p: Published, names: RegExp) => kindsOf(p, "date").sort((a, b) => (names.test(b) ? 1 : 0) - (names.test(a) ? 1 : 0))[0];
const str = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : typeof v === "object" ? "" : String(v));
const titleOf = (p: Published, it: Record<string, unknown>) => str(it[titleField(p)]) || `#${str(it.id) || "?"}`;
const bodyOf = (p: Published, it: Record<string, unknown>) => { const f = bodyField(p); return f ? str(it[f]) : ""; };

const xml = (s: string) => s.replace(/[^\t\n\r -\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, "").replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" }[c]!));
const htmlEsc = (s: string) => s.replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c]!));
/** RFC 5545 text: backslash-escape \ ; , and newlines, then fold lines over 75 octets. */
const ics = (s: string) => s.replace(/[\\;,]/g, (c) => "\\" + c).replace(/\r?\n/g, "\\n");
const fold = (line: string) => line.match(/.{1,74}/gsu)!.join("\r\n "); // every 74 chars, continuation lines start with a space
const dayOnly = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
/** ";VALUE=DATE:20261225" for a date with no time (an end is the day after the last), else ":<UTC instant>"; "" when unreadable. */
const icsWhen = (v: unknown, end = false) => {
  if (!dayOnly(v)) return icsDate(v) && `:${icsDate(v)}`;
  const d = new Date(`${v}T00:00:00Z`);
  if (isNaN(+d)) return "";
  d.setUTCDate(d.getUTCDate() + (end ? 1 : 0));
  return `;VALUE=DATE:${d.toISOString().slice(0, 10).replace(/-/g, "")}`;
};
const icsDate = (v: unknown) => { if (typeof v === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?$/.test(v)) return `${v.slice(0, 16)}:${v.slice(17, 19) || "00"}`.replace(/[-:]/g, ""); /* no zone: a wall time, not the relay's */ const d = new Date(v as string | number); return isNaN(+d) ? "" : d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, ""); };

/** Each format's media type and whether it's served now (a page/feed turned off, or ICS on a non-event list, is not). */
export const served = (p: Published, f: Format) => !!p.formats[f] && (f !== "ics" || p.type === "event");
export const mime: Record<Format, string> = { page: "text/html; charset=utf-8", rss: "application/rss+xml; charset=utf-8", ics: "text/calendar; charset=utf-8", json: "application/json; charset=utf-8" };

/** The JSON a reader gets: the list as data, read-only, with no device or relay details. */
export const toJson = (p: Published) => JSON.stringify({ title: p.title, type: p.type, updated: new Date(p.updated).toISOString(), items: p.items }, null, 2);

export function toRss(p: Published, selfUrl: string): string {
  const body = bodyField(p), items = p.items.map((it) => {
    const guid = `${selfUrl}#${xml(str(it.id))}`, when = it.at ?? it[dateField(p, /^(date|published|at|created)/i) ?? ""];
    const desc = bodyOf(p, it) || Object.keys(p.fields).filter((f) => f !== titleField(p) && f !== body).map((f) => `${f}: ${str(it[f])}`).filter((l) => !l.endsWith(": ")).join("\n");
    return `    <item>\n      <title>${xml(titleOf(p, it))}</title>\n      <guid isPermaLink="false">${guid}</guid>\n` +
      (desc ? `      <description>${xml(desc)}</description>\n` : "") + (when ? `      <pubDate>${new Date(when as number).toUTCString()}</pubDate>\n` : "") + `    </item>`;
  }).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0">\n  <channel>\n    <title>${xml(p.title)}</title>\n    <link>${xml(selfUrl)}</link>\n    <description>${xml(p.title)} — published from Utopia</description>\n    <lastBuildDate>${new Date(p.updated).toUTCString()}</lastBuildDate>\n${items}\n  </channel>\n</rss>\n`;
}

export function toIcs(p: Published, selfUrl: string): string {
  const startF = dateField(p, /^(start|begin|from|date|due)/i), endF = kindsOf(p, "date").find((f) => /^(end|until|to)/i.test(f));
  const loc = kindsOf(p, "text").find((f) => /^(location|place|where|venue)/i.test(f));
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Utopia//Publish//EN", "CALSCALE:GREGORIAN", `X-WR-CALNAME:${ics(p.title)}`];
  for (const it of p.items) {
    const start = icsWhen(it[startF ?? ""]);
    if (!start) continue; // an event with no start can't be a VEVENT
    const end = endF ? icsWhen(it[endF], true) : "";
    lines.push("BEGIN:VEVENT", `UID:${ics(str(it.id))}@${ics(selfUrl)}`, `DTSTAMP:${icsDate(p.updated)}`, `DTSTART${start}`);
    if (end) lines.push(`DTEND${end}`);
    lines.push(`SUMMARY:${ics(titleOf(p, it))}`);
    if (loc && str(it[loc])) lines.push(`LOCATION:${ics(str(it[loc]))}`);
    if (bodyOf(p, it)) lines.push(`DESCRIPTION:${ics(bodyOf(p, it))}`);
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

function toHtml(p: Published, selfUrl: string): string {
  const body = bodyField(p), rows = p.items.map((it) => {
    const extra = Object.keys(p.fields).filter((f) => f !== titleField(p) && f !== body && str(it[f])).map((f) => `<span class="k">${htmlEsc(f)}</span> ${htmlEsc(str(it[f]))}`).join(" · ");
    return `    <li><h2>${htmlEsc(titleOf(p, it))}</h2>${bodyOf(p, it) ? `<p>${htmlEsc(bodyOf(p, it))}</p>` : ""}${extra ? `<p class="m">${extra}</p>` : ""}</li>`;
  }).join("\n");
  const feeds = (["rss", "ics", "json"] as const).filter((f) => served(p, f)).map((f) => `<a href="${htmlEsc(selfUrl)}.${f}">${f.toUpperCase()}</a>`).join(" · ");
  return `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">\n<meta name="robots" content="noindex">\n<title>${htmlEsc(p.title)}</title>\n<style>body{font:16px/1.5 system-ui,sans-serif;max-width:40rem;margin:2rem auto;padding:0 1rem;color:#111}h1{font-size:1.4rem}ul{list-style:none;padding:0}li{border-top:1px solid #ddd;padding:1rem 0}h2{font-size:1.1rem;margin:0}p{margin:.3rem 0 0}.m{color:#666;font-size:.9rem}.k{color:#888}.n{color:#666;font-size:.85rem}a{color:#06c}@media(prefers-color-scheme:dark){body{background:#111;color:#eee}li{border-color:#333}}</style>\n</head><body>\n<h1>${htmlEsc(p.title)}</h1>\n<p class="n">Published from Utopia — anyone with this link can read it. ${p.items.length} item${p.items.length === 1 ? "" : "s"}.${feeds ? " " + feeds : ""}</p>\n<ul>\n${rows}\n</ul>\n</body></html>\n`;
}

export function render(p: Published, f: Format, selfUrl: string): string {
  return f === "json" ? toJson(p) : f === "rss" ? toRss(p, selfUrl) : f === "ics" ? toIcs(p, selfUrl) : toHtml(p, selfUrl);
}
