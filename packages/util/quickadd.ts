import { decimalText } from "./decimal";
import { lazyLib } from "@utopia/util/lazyLib";
import { pad2, ymd } from "@utopia/util/date";
const chronoLib = lazyLib(() => import("chrono-node")); // 0.5 MB of date parsers in a dozen languages: loaded after Home or at the first line typed (ADR 0063)

// Quick add: one typed or spoken line ("dinner with Sam fri 7pm #home !2", "coffee 4.50", "pay rent every month") becomes fields.
// Dates are chrono-node (MIT, a dozen languages); the rest is a few marks: #tag, @person, !1 priority, an amount with a currency, and "every ...".
// `parseText(text, fields)` fills only the fields the list has, matched by name (a date goes to due, date, when...), so any list can take it. Offline; `ask` stays the smarter option.
type Row = Record<string, unknown>;
type QuickFn = { returnType: "any"; run(args: Record<string, unknown>, ctx?: { locale?: string }): unknown }; // structurally an A2uiFunction; util must not import @utopia/a2ui

const LANGS = ["de", "es", "fr", "ja", "nl", "pt", "ru", "zh", "sv", "uk", "it", "fi", "vi", "id", "ar"] as const;
const CODES = "USD|EUR|GBP|JPY|INR|CAD|AUD|CHF|CNY|MXN|BRL|KRW|SEK|NZD";
const SYMBOL: Record<string, string> = { "$": "USD", "€": "EUR", "£": "GBP", "¥": "JPY", "₹": "INR" };
const DAY = "mon|tue|wed|thu|fri|sat|sun";
const BYDAY: Record<string, string> = { mon: "MO", tue: "TU", wed: "WE", thu: "TH", fri: "FR", sat: "SA", sun: "SU" };
const FREQ: Record<string, string> = { day: "DAILY", week: "WEEKLY", month: "MONTHLY", year: "YEARLY", daily: "DAILY", weekly: "WEEKLY", monthly: "MONTHLY", yearly: "YEARLY", annually: "YEARLY" };
/** Which list fields each parsed part can fill, in the order tried. */
const FILLS: Record<string, string[]> = {
  title: ["title", "name", "text", "task", "summary", "item", "what"],
  date: ["due", "date", "when", "day", "start", "deadline", "on"],
  time: ["time", "at", "starts"],
  mins: ["mins", "minutes", "duration"],
  tags: ["tags", "labels", "tag", "label"],
  people: ["people", "who", "with", "attendees", "guests", "person", "contacts"],
  amount: ["amount", "price", "cost", "total", "spent", "value"],
  currency: ["currency"],
  priority: ["priority", "pri", "importance", "level"],
  rule: ["rule"],
  repeat: ["repeat"],
};

/** Takes the first match of `re` out of `s`; the rest and the match. */
const take = (s: string, re: RegExp): [string, RegExpExecArray | null] => { const m = re.exec(s); return m ? [(s.slice(0, m.index) + " " + s.slice(m.index + m[0].length)), m] : [s, null]; };
const takeAll = (s: string, re: RegExp): [string, string[]] => { const got: string[] = []; return [s.replace(re, (_, v: string) => (got.push(v), " ")), got]; };

/** What a line says, by part: title, date ("YYYY-MM-DD"), time ("HH:MM"), mins, tags, people, amount (a decimal string), currency, priority (1 is highest), rule (RRULE) and repeat. Parts the line lacks are left out. */
/** Start loading the date parser now (a quick-add box got focus), so the line typed into it is parsed in full on any link. */
export const warmQuick = () => void chronoLib.start().catch(() => undefined);

export function parseQuick(input: string, now = new Date(), lang = "en"): Row {
  const out: Row = {};
  let s = ` ${input} `;
  let tags: string[], people: string[];
  [s, tags] = takeAll(s, /(?<=\s)#([\p{L}\d_/-]+)/gu);
  [s, people] = takeAll(s, /(?<=\s)@([\p{L}\d_.-]+)/gu);
  let m: RegExpExecArray | null;
  [s, m] = take(s, /(?<=\s)!([1-4])(?=\s)/);
  if (m) out.priority = Number(m[1]);
  // repeats: "every 2 weeks", "every mon, thu", "daily"; the first listed weekday is the first date
  let rule = "", first: Date | undefined;
  [s, m] = take(s, /\bevery\s+(?:(\d+)\s+)?(day|week|month|year)s?\b/i);
  if (m) rule = `FREQ=${FREQ[m[2].toLowerCase()]}${Number(m[1]) > 1 ? `;INTERVAL=${m[1]}` : ""}`;
  else if ((m = new RegExp(`\\bevery\\s+((?:(?:${DAY})[a-z]*\\s*(?:,|and|&)?\\s*)+)`, "i").exec(s))) {
    const days = [...new Set([...m[1].matchAll(new RegExp(DAY, "gi"))].map((d) => d[0].toLowerCase()))];
    rule = `FREQ=WEEKLY;BYDAY=${days.map((d) => BYDAY[d]).join(",")}`;
    first = Array.from({ length: 7 }, (_, i) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + i)).find((d) => days.includes(Object.keys(BYDAY)[d.getDay() ? d.getDay() - 1 : 6]));
    s = s.replace(m[0], " ");
  } else { [s, m] = take(s, /\b(daily|weekly|monthly|yearly|annually)\b/i); if (m) rule = `FREQ=${FREQ[m[1].toLowerCase()]}`; }
  // the date and time
  let hit: ReturnType<typeof import("chrono-node").parse>[number] | undefined;
  if (chronoLib.loaded) { const chrono = chronoLib.use(), parser = (chrono as unknown as Record<string, typeof chrono>)[(LANGS as readonly string[]).includes(lang) ? lang : "en"] ?? chrono; hit = parser.parse(s, now, { forwardDate: true })[0]; }
  else void chronoLib.start().catch(() => undefined); // not here yet (a slow link): this line keeps its date words in the title, the next one has them parsed
  if (hit) {
    const d = hit.start.date();
    out.date = ymd(d);
    if (hit.start.isCertain("hour")) out.time = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
    if (hit.end && hit.start.isCertain("hour")) out.mins = Math.max(1, Math.round((hit.end.date().getTime() - d.getTime()) / 6e4));
    s = s.slice(0, hit.index) + " " + s.slice(hit.index + hit.text.length);
  }
  if (first) out.date = ymd(first); // the first of the listed weekdays, today included
  if (rule) { out.rule = rule; out.repeat = /^FREQ=(\w+)$/.test(rule) ? { DAILY: "day", WEEKLY: "week", MONTHLY: "month", YEARLY: "year" }[rule.slice(5)] : rule; out.date ??= ymd(now); }
  // an amount: $4.50, 4.50 EUR, or a bare number with cents
  [s, m] = take(s, new RegExp(`([$€£¥₹])\\s?(\\d(?:[\\d.,]*\\d)?)|(?<=\\s)(\\d(?:[\\d.,]*\\d)?)\\s?(${CODES})(?=\\s)|(?<=\\s)(\\d+\\.\\d{1,2})(?=\\s)`, "i"));
  if (m) { out.amount = decimalText(m[2] ?? m[3] ?? m[5]); if (m[1] || m[4]) out.currency = m[1] ? SYMBOL[m[1]] : m[4].toUpperCase(); }
  if (tags.length) out.tags = tags;
  if (people.length) out.people = people;
  const title = s.replace(/\s+/g, " ").replace(/\s*[,;]\s*$/, "").replace(/\s+(?:on|at|by|from|due|for|until|every|next)\s*$/i, "").trim();
  if (title) out.title = title;
  return out;
}

/** The line as the fields a list has: `fields` is its field names (or an object keyed by them). Each part goes to the first field that can hold it and isn't taken; parts with no field are dropped. With no `fields` every part is returned. */
export function parseText(text: unknown, fields?: unknown, now = new Date(), locale = "en"): Row {
  const parts = parseQuick(String(text ?? ""), now, locale.split("-")[0].toLowerCase());
  const names = Array.isArray(fields) ? fields.map(String) : fields && typeof fields === "object" ? Object.keys(fields) : null;
  if (!names) return parts;
  const free = new Map(names.map((n) => [n.toLowerCase(), n])), out: Row = {};
  for (const [part, value] of Object.entries(parts)) {
    const at = [part, ...(FILLS[part] ?? [])].find((k) => free.has(k));
    if (at) { out[free.get(at)!] = value; free.delete(at); }
  }
  return out;
}

export const quickAddFunctions: Record<string, QuickFn> = {
  /** One line as fields: parseText(text: "dinner with Sam fri 7pm #home !2", fields: ["title", "due", "time", "tags", "priority"]) → {title, due, time, tags, priority}. Add `fields` from the list's own names so only they are filled. */
  parseText: { returnType: "any", run: ({ text, fields }, ctx) => parseText(text, fields, new Date(), ctx?.locale ?? "en") },
};
