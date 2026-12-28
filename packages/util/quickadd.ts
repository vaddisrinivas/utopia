import { localeMark, numberText } from "./decimal";
import { lazyLib } from "@utopia/util/lazyLib";
import { pad2, ymd } from "@utopia/util/date";
const chronoLib = lazyLib(() => import("chrono-node")); // 0.5 MB of date parsers in a dozen languages: loaded after Home or at the first line typed (ADR 0063)

// Quick add: one typed or spoken line ("dinner with Sam fri 7pm #home !2", "coffee 4.50", "pay rent every month") becomes fields.
// Dates are chrono-node (MIT, a dozen languages); the rest is a few marks: #tag, @person, !1 priority, an amount with a currency, and "every ...".
// `parseText(text, fields)` fills only the fields the list has, matched by name (a date goes to due, date, when...), so any list can take it; what has no field stays in the title. Offline; `ask` stays the smarter option.
type Row = Record<string, unknown>;
type QuickFn = { returnType: "any"; run(args: Record<string, unknown>, ctx?: { locale?: string }): unknown }; // structurally an A2uiFunction; util must not import @utopia/a2ui

const LANGS = ["de", "es", "fr", "ja", "nl", "pt", "ru", "zh", "sv", "uk", "it", "fi", "vi", "id", "ar"] as const;
const CODES = "USD|EUR|GBP|JPY|INR|CAD|AUD|CHF|CNY|MXN|BRL|KRW|SEK|NZD";
const CASH = new RegExp(`([$€£¥₹])\\s?(\\d(?:[\\d.,]*\\d)?)|(?<=\\s)(\\d(?:[\\d.,]*\\d)?)\\s?(${CODES})(?=\\s)`, "i");
const SYMBOL: Record<string, string> = { "$": "USD", "€": "EUR", "£": "GBP", "¥": "JPY", "₹": "INR" };
const DAY = "\\b(?:mon|tue|tues|wed|wednes|thu|thur|thurs|fri|sat|satur|sun)(?:day)?s?\\b"; // whole words: "every friend" is no Friday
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

/** Start loading the date parser now (a quick-add box got focus), so the line typed into it is parsed in full on any link. */
export const warmQuick = () => void chronoLib.start().catch(() => undefined);

type Holds = (part: string) => boolean;
type Match = RegExpExecArray | null;

/** #tags, @people and !priority. */
function takeMarks(line: string, holds: Holds) {
  let s = line, tags: string[] = [], people: string[] = [], m: Match = null;
  if (holds("tags")) [s, tags] = takeAll(s, /(?<=\s)#([\p{L}\p{M}\u200c\u200d\d_/-]+)/gu);
  if (holds("people")) [s, people] = takeAll(s, /(?<=\s)@([\p{L}\p{M}\u200c\u200d\d_.-]+)/gu);
  if (holds("priority")) [s, m] = take(s, /(?<=\s)!([1-4])(?=\s)/);
  return { s, tags, people, priority: m ? Number(m[1]) : undefined };
}

type Repeat = { s: string; rule: string; first?: Date; matched: Match };
/** "every mon, thu": the first listed weekday is the first date. */
function weekdays(s: string, m: RegExpExecArray, now: Date): Repeat {
  const days = [...new Set([...m[1].matchAll(new RegExp(DAY, "gi"))].map((d) => d[0].slice(0, 3).toLowerCase()))];
  const first = Array.from({ length: 7 }, (_, i) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + i)).find((d) => days.includes(Object.keys(BYDAY)[d.getDay() ? d.getDay() - 1 : 6]));
  return { s: s.replace(m[0], " "), rule: `FREQ=WEEKLY;BYDAY=${days.map((d) => BYDAY[d]).join(",")}`, first, matched: m };
}
/** "every 2 weeks", "every mon, thu", "daily". */
function findRepeat(line: string, now: Date): Repeat {
  const [s, every] = take(line, /\bevery\s+(?:(\d+)\s+)?(day|week|month|year)s?\b/i);
  if (every) return { s, rule: `FREQ=${FREQ[every[2].toLowerCase()]}${Number(every[1]) > 1 ? `;INTERVAL=${every[1]}` : ""}`, matched: every };
  const listed = new RegExp(`\\bevery\\s+(${DAY}(?:\\s*(?:,|and|&)?\\s*${DAY})*)`, "i").exec(s);
  if (listed) return weekdays(s, listed, now);
  const [rest, word] = take(s, /\b(daily|weekly|monthly|yearly|annually)\b/i);
  return { s: rest, rule: word ? `FREQ=${FREQ[word[1].toLowerCase()]}` : "", matched: word };
}
/** The repeat in the line; its words stay (and are kept out of the date) when there is no place for it. */
function takeRepeat(line: string, holds: Holds, now: Date): Repeat & { stays: string } {
  const found = findRepeat(line, now);
  const stays = found.matched && !holds("rule") && !holds("repeat") ? found.matched[0] : "";
  return stays ? { ...found, s: line, rule: "", stays } : { ...found, stays };
}

/** Whether a region writes the day before the month; not known for plain "en". */
const dayLeads = (locale: string) => (locale === "en" || locale.startsWith("en-u-") ? undefined : new Intl.DateTimeFormat(locale, { day: "numeric", month: "numeric" }).formatToParts(new Date()).find((p) => p.type !== "literal")?.type === "day");
/** `day` of `month` in the year said, else the next one to come; nothing for a day that isn't there. */
const dayOn = (day: number, month: number, y: string | undefined, now: Date) => {
  const on = (year: number) => new Date(year, month - 1, day), d = on(y ? Number(y) + (y.length < 4 ? 2000 : 0) : now.getFullYear()), at = !y && ymd(d) < ymd(now) ? on(now.getFullYear() + 1) : d;
  return at.getDate() === day && at.getMonth() === month - 1 ? { date: ymd(at) } : {};
};
/** A day in figures: "31.12.", "31.12.2027", "3/4/2027". With points the day is first; else a number over 12 says it, or the order of the person's own region. Without that (plain "en") it has no `date`: the words stay, nothing is guessed. */
function figures(line: string, now: Date, locale: string): { at: number; text: string; date?: string } | undefined {
  const m = /(?<=\s)(?:(\d\d?)\.(\d\d?)\.(\d{4}|\d\d)?|(\d\d?)\/(\d\d?)(?:\/(\d{4}|\d\d))?)(?=[\s,;])/.exec(line);
  if (!m) return undefined;
  const [a, b] = [Number(m[1] ?? m[4]), Number(m[2] ?? m[5])], y = m[3] ?? m[6], its = { at: m.index, text: m[0] };
  const dayFirst = !!m[1] || a > 12 || a === b || (b > 12 ? false : dayLeads(locale));
  if (dayFirst === undefined) return its;
  return { ...its, ...(dayFirst ? dayOn(a, b, y, now) : dayOn(b, a, y, now)) };
}

/** The date and time, and the line without their words. */
function takeWhen(line: string, words: string, holds: Holds, now: Date, locale: string): { s: string; when: Row } {
  const day = holds("date") ? figures(words, now, locale) : undefined, blank = (x: string) => x.slice(0, day!.at) + " ".repeat(day!.text.length) + x.slice(day!.at + day!.text.length), lang = locale.split("-")[0].toLowerCase();
  if (!day) return takeWords(line, words, holds, now, lang);
  if (!day.date) return { s: line, when: {} };
  const { s, when } = takeWords(blank(line), blank(words), holds, now, lang);
  return { s, when: { ...when, date: day.date } };
}
function takeWords(s: string, dates: string, holds: Holds, now: Date, lang: string): { s: string; when: Row } {
  if (!holds("date")) return { s, when: {} }; // its words stay
  if (!chronoLib.loaded) { void chronoLib.start().catch(() => undefined); return { s, when: {} }; } // not here yet (a slow link): this line keeps its date words in the title, the next one has them parsed
  const chrono = chronoLib.use(), parser = (chrono as unknown as Record<string, typeof chrono>)[(LANGS as readonly string[]).includes(lang) ? lang : "en"] ?? chrono;
  const hit = parser.parse(dates, now, { forwardDate: true })[0];
  if (!hit) return { s, when: {} };
  const d = hit.start.date(), timed = hit.start.isCertain("hour");
  const when: Row = { date: ymd(d) };
  if (timed) when.time = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  if (hit.end && timed) when.mins = Math.max(1, Math.round((hit.end.date().getTime() - d.getTime()) / 6e4));
  const whole = (!when.time || holds("time")) && (!hit.end || holds(when.mins ? "mins" : "$end")); // "fri 7pm" where only the day has a place: the words stay too
  return { s: whole ? s.slice(0, hit.index) + " " + s.slice(hit.index + hit.text.length) : s, when };
}

/** The RRULE, and its short word when it is a plain one; it starts today when no date was said. */
function setRepeat(out: Row, rule: string, now: Date): void {
  if (!rule) return;
  out.rule = rule;
  out.repeat = /^FREQ=(\w+)$/.test(rule) ? { DAILY: "day", WEEKLY: "week", MONTHLY: "month", YEARLY: "year" }[rule.slice(5)] : rule;
  out.date ??= ymd(now);
}

/** An amount: $4.50, 4.50 EUR, or a bare number with cents. */
function takeAmount(line: string, holds: Holds, lang: string): { s: string; money: Row } {
  if (!holds("amount")) return { s: line, money: {} };
  const [s, m] = take(line, new RegExp(`${CASH.source}|(?<=\\s)(\\d+\\.\\d{1,2})(?=\\s)`, "i"));
  if (!m) return { s, money: {} };
  const amount = numberText(m[2] ?? m[3] ?? m[5], { decimal: localeMark(lang) });
  if (!amount) return { s: `${s.slice(0, m.index)} ${m[0]} ${s.slice(m.index)}`, money: {} }; // not a number: the words stay in the title
  if (m[4] && !holds("currency")) return { s: `${s} ${m[4]}`, money: { amount } };
  return { s, money: { amount, ...(m[1] || m[4] ? { currency: m[1] ? SYMBOL[m[1]] : m[4].toUpperCase() } : {}) } };
}

/** What is left of the line once the parts are out. */
const LINK = /\s(?:on|at|by|from|due|for|until|every|next)\s*$/i; // a word that led to a date or an amount; the line's own last word ("turn heating on #home") and "turn it on tomorrow" are the sentence's
const titleOf = (s: string, input: string, said: string) => (s === ` ${input} ` || LINK.test(said) || /\s(?:turn|switch|put|keep|leave)\s.*\son\s+(?:today|tonight|tomorrow)\s*$/i.test(said) ? s : s.replace(/\s*[,;]\s*$/, "").replace(LINK, "")).replace(/\s+/g, " ").trim();

/** What a line says, by part (`holds` names the parts that have a place; the words of the others stay in the title): title, date ("YYYY-MM-DD"), time ("HH:MM"), mins, tags, people, amount (a decimal string), currency, priority (1 is highest), rule (RRULE) and repeat. Parts the line lacks are left out. */
export function parseQuick(input: string, now = new Date(), locale = "en", holds: Holds = () => true): Row {
  const lang = locale.split("-")[0].toLowerCase();
  const marks = takeMarks(` ${input} `, holds);
  const repeat = takeRepeat(marks.s, holds, now);
  // where a date is looked for: not in such a repeat, nor in a price ("$4.50 tomorrow" is not 4:50)
  const dates = [repeat.stays, CASH.exec(repeat.s)?.[0] ?? ""].reduce((d, w) => d.replace(w, () => " ".repeat(w.length)), repeat.s);
  const timed = takeWhen(repeat.s, dates, holds, now, locale);
  const out: Row = { ...(marks.priority !== undefined && { priority: marks.priority }), ...timed.when };
  if (repeat.first && holds("date")) out.date = ymd(repeat.first); // the first of the listed weekdays, today included
  setRepeat(out, repeat.rule, now);
  const amount = takeAmount(timed.s, holds, lang);
  Object.assign(out, amount.money);
  if (marks.tags.length) out.tags = marks.tags;
  if (marks.people.length) out.people = marks.people;
  const title = titleOf(amount.s, input, marks.s);
  if (title) out.title = title;
  return out;
}

/** The line as the fields a list has: `fields` is its field names, or an object of them by type (then a part only goes where its kind fits, and a date to the first date field when none is named for it). Each part goes to the first field that can hold it; the words of a part with no field stay in the title, so nothing typed is lost. With no `fields` every part is returned. */
export function parseText(text: unknown, fields?: unknown, now = new Date(), locale = "en"): Row {
  const line = String(text ?? "");
  if (!fields || typeof fields !== "object") return parseQuick(line, now, locale);
  const types = Array.isArray(fields) ? {} : (fields as Record<string, unknown>), names = Array.isArray(fields) ? fields.map(String) : Object.keys(types);
  const fits = (part: string, t: unknown) => t === "number" ? /^(amount|mins|priority)$/.test(part) : t === "date" ? part === "date" : !/^(choice|bool|id)$/.test(String(t));
  const slot = (part: string) => [part, ...(FILLS[part] ?? [])].map((k) => names.find((n) => n.toLowerCase() === k)).find((n) => n && fits(part, types[n])) ?? (part === "date" ? names.find((n) => types[n] === "date") : undefined);
  const parts = parseQuick(line, now, locale, (part) => !!slot(part)), out: Row = {};
  if (!parts.title && line.trim()) parts.title = line.trim();
  for (const [part, v] of Object.entries(parts)) { const at = slot(part), t = types[at ?? ""]; if (at) out[at] = t === "number" ? Number(v) : t === "text" && Array.isArray(v) ? v.join(", ") : v; }
  return out;
}

export const quickAddFunctions: Record<string, QuickFn> = {
  /** One line as fields: parseText(text: "dinner with Sam fri 7pm #home !2", fields: ["title", "due", "time", "tags", "priority"]) → {title, due, time, tags, priority}. `fields` may also be the list's shape ({title: "text", price: "number"}): then a part only goes where its kind fits. What has no field stays in the title. */
  parseText: { returnType: "any", run: ({ text, fields }, ctx) => parseText(text, fields, new Date(), ctx?.locale ?? "en") },
};
