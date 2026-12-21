import { lines, tool, type Field, type Inputs, type Out, type Tool } from "./kit";

// Line, case and extraction tools over pasted text.
const TXT: Field = { name: "text", kind: "long" };
const S = (i: Inputs, k = "text") => String(i[k] ?? "");
const T = (id: string, name: string, summary: string, run: (s: string) => Out, tests: [string, Out][]): Tool =>
  tool({ id, name, summary, group: "text", in: [TXT], run: (i) => run(S(i)), tests: tests.map(([a, b]) => [{ text: a }, b]) });

/** Seeded PRNG (mulberry32) so random tools are repeatable when a seed is given. */
export const rng = (seed?: number) => {
  if (seed === undefined || Number.isNaN(seed)) return Math.random;
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
};
export const shuffle = <X>(xs: X[], r: () => number) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

/** Words of an identifier or phrase: splits camelCase, digits and punctuation. */
export const words = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").split(/[^A-Za-z0-9\u00C0-\uFFFF]+/).filter(Boolean);
const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
export const stripAccents = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[ßæœøłđðþÆŒØŁĐÐÞ]/g, (c) => ({ ß: "ss", æ: "ae", œ: "oe", ø: "o", ł: "l", đ: "d", ð: "d", þ: "th", Æ: "AE", Œ: "OE", Ø: "O", Ł: "L", Đ: "D", Ð: "D", Þ: "TH" })[c]!);
export const CASES: Record<string, (s: string) => string> = {
  camel: (s) => words(s).map((w, i) => (i ? cap(w) : w.toLowerCase())).join(""),
  pascal: (s) => words(s).map(cap).join(""),
  snake: (s) => words(s).map((w) => w.toLowerCase()).join("_"),
  kebab: (s) => words(s).map((w) => w.toLowerCase()).join("-"),
  constant: (s) => words(s).map((w) => w.toUpperCase()).join("_"),
  title: (s) => words(s).map(cap).join(" "),
  sentence: (s) => { const w = words(s).map((x) => x.toLowerCase()).join(" "); return w.charAt(0).toUpperCase() + w.slice(1); },
  slug: (s) => words(stripAccents(s)).map((w) => w.toLowerCase()).join("-"),
};

const uniq = <X>(xs: X[]) => [...new Set(xs)];
const all = (s: string, re: RegExp, g = 0) => Array.from(s.matchAll(re), (m) => m[g]);
const ipv4 = /\b(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b/g;
const URL_RE = /\bhttps?:\/\/[^\s<>"'`)\]]+[^\s<>"'`)\].,;:!?]/gi;
const MONTHS = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const HASH_KIND: Record<number, string> = { 32: "MD5", 40: "SHA-1", 64: "SHA-256", 128: "SHA-512" };
const EXTRACT: [string, string, string, (s: string) => string[], [string, string][], boolean?][] = [
  ["text.extract-emails", "Extract Emails", "List every email address in the text.", (s) => all(s, /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g), [["Mail a.b@x.io or c@d.co.uk, a.b@x.io", "a.b@x.io\nc@d.co.uk"], ["no @ here", ""]]],
  ["text.extract-urls", "Extract URLs", "List every http(s) link in the text.", (s) => all(s, URL_RE), [["See https://a.com/x?y=1. And (http://b.org)", "https://a.com/x?y=1\nhttp://b.org"], ["https://x.io/a, https://x.io/a!", "https://x.io/a"]]],
  ["text.extract-domains", "Extract Domains", "List the domain names mentioned in the text.", (s) => all(s, /\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}\b/gi).filter((d) => !/^\d+(\.\d+)+$/.test(d) && /[a-z]{2,}$/i.test(d)).map((d) => d.toLowerCase()), [["Go to https://www.Example.com/a and mail me@sub.test.org; v1.2", "www.example.com\nsub.test.org"], ["IP 10.0.0.1 only", ""]]],
  ["text.extract-ips", "Extract IP Addresses", "List valid IPv4 addresses.", (s) => all(s, ipv4), [["from 10.0.0.1 to 192.168.1.255, not 300.1.1.1", "10.0.0.1\n192.168.1.255"], ["999.1.1.1 and 1.2.3", ""]]],
  ["text.extract-macs", "Extract MAC Addresses", "List MAC addresses written with : or -.", (s) => all(s, /\b[0-9a-f]{2}([:-])(?:[0-9a-f]{2}\1){4}[0-9a-f]{2}\b/gi), [["eth0 00:1A:2b:3c:4D:5e wlan 00-11-22-33-44-55 bad 00:11-22:33:44:55", "00:1A:2b:3c:4D:5e\n00-11-22-33-44-55"], ["AA:BB:CC:DD:EE:FF;AA:BB:CC:DD:EE:FF", "AA:BB:CC:DD:EE:FF"]]],
  ["text.extract-hashes", "Extract Hashes", "Find hex strings the length of MD5, SHA-1, SHA-256 or SHA-512 hashes.", (s) => all(s, /\b(?:[0-9a-f]{128}|[0-9a-f]{64}|[0-9a-f]{40}|[0-9a-f]{32})\b/gi).map((h) => `${h}  ${HASH_KIND[h.length]}`), [["md5 d41d8cd98f00b204e9800998ecf8427e sha1 da39a3ee5e6b4b0d3255bfef95601890afd80709 short abc123", "d41d8cd98f00b204e9800998ecf8427e  MD5\nda39a3ee5e6b4b0d3255bfef95601890afd80709  SHA-1"], ["e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855 and d41d8cd98f00b204e9800998ecf8427ef", "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855  SHA-256"]]],
  ["text.extract-hashtags", "Extract Hashtags", "List every #hashtag.", (s) => all(s, /(?:^|[^\w&#/])(#[A-Za-z0-9_\u00C0-\uFFFF]*[A-Za-z_\u00C0-\uFFFF][A-Za-z0-9_\u00C0-\uFFFF]*)/g, 1), [["Love #summer and #Été2026! #1 x#no #summer", "#summer\n#Été2026"], ["#a#b and C#", "#a"]]],
  ["text.extract-mentions", "Extract @Mentions", "List every @handle (not email addresses).", (s) => all(s, /(?:^|[^\w@.])(@[A-Za-z0-9_](?:[A-Za-z0-9_.]*[A-Za-z0-9_])?)/g, 1), [["hi @ann_b and @Bob.x, mail c@d.com @ann_b", "@ann_b\n@Bob.x"], ["email@x.com @_ok", "@_ok"]]],
  ["text.extract-numbers", "Extract Numbers", "List every integer, decimal or scientific number.", (s) => all(s, /[-+]?(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d+)?(?:[eE][-+]?\d+)?/g).filter((n) => /\d/.test(n)), [["5 apples, -3.5 kg, 1,200 and 6.02e23 or .5", "5\n-3.5\n1,200\n6.02e23\n.5"], ["7 and 7", "7\n7"]], false],
  ["text.extract-paths", "Extract File Paths", "List Unix and Windows file paths.", (s) => { const t = s.replace(URL_RE, " "); return [...all(t, /(?:^|[\s"'(=])((?:~|\.{1,2})?\/(?:[\w.@+-]+\/)*[\w.@+-]+\/?)/g, 1), ...all(t, /(?:[A-Za-z]:\\|\\\\)[^\s:*?"<>|]+/g)].map((p) => p.replace(/[.,;!?)]+$/, "")); }, [["open /etc/hosts and ~/notes/a.txt or C:\\Users\\me\\x.doc, see https://x.com/a/b", "/etc/hosts\n~/notes/a.txt\nC:\\Users\\me\\x.doc"], ["see ./src/app.ts and ../up.", "./src/app.ts\n../up"]]],
  ["text.extract-phones", "Extract Phone Numbers", "List phone-number-like sequences (7–15 digits).", (s) => all(s, /\+?\(?\d[\d\s().-]{5,}\d/g).map((p) => p.trim()).filter((p) => { const d = p.replace(/\D/g, "").length; return d >= 7 && d <= 15 && !/^\d{4}-\d{2}-\d{2}$/.test(p); }), [["Call +1 (555) 123-4567 or 020 7946 0958; order 12", "+1 (555) 123-4567\n020 7946 0958"], ["Dates 2026-12-06 and 12345 aren't phones", ""]]],
  ["text.extract-dates", "Extract Dates", "List ISO, d/m/y-style and written-out dates.", (s) => all(s, new RegExp(`\\b(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[/.-]\\d{1,2}[/.-](?:\\d{4}|\\d{2})|\\d{1,2}(?:st|nd|rd|th)? (?:${MONTHS})\\.?,? \\d{4}|(?:${MONTHS})\\.? \\d{1,2}(?:st|nd|rd|th)?,? \\d{4})\\b`, "gi")), [["Due 2026-12-06, paid 6/12/2026 and 06.12.26; met on 3 March 2025 or Dec 25, 2024.", "2026-12-06\n6/12/2026\n06.12.26\n3 March 2025\nDec 25, 2024"], ["no dates, just 12/2026 and v1.2", ""]]],
];

/** Text transforms shared by the "selected text" and "transform" tools. */
export const TRANSFORMS: Record<string, (s: string) => string> = {
  uppercase: (s) => s.toUpperCase(),
  lowercase: (s) => s.toLowerCase(),
  ...Object.fromEntries(Object.entries(CASES).map(([k, f]) => [`${k} case`, (s: string) => lines(s).map(f).join("\n")])),
  "trim lines": (s) => lines(s).map((l) => l.trim()).join("\n"),
  "collapse spaces": (s) => s.replace(/[ \t]+/g, " "),
  "remove empty lines": (s) => lines(s).filter((l) => l.trim()).join("\n"),
  "sort lines": (s) => lines(s).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).join("\n"),
  "reverse lines": (s) => lines(s).reverse().join("\n"),
  "unique lines": (s) => uniq(lines(s)).join("\n"),
  "reverse text": (s) => Array.from(s).reverse().join(""),
  "remove accents": stripAccents,
  "straight quotes": (s) => s.replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'").replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"'),
  "url encode": encodeURIComponent,
  "url decode": (s) => decodeURIComponent(s.replace(/\+/g, " ")),
  "number lines": (s) => { const l = lines(s), w = String(l.length).length; return l.map((x, i) => `${String(i + 1).padStart(w)} ${x}`).join("\n"); },
  "join lines": (s) => lines(s).map((l) => l.trim()).filter(Boolean).join(" "),
};

export const tools: Tool[] = [
  ...EXTRACT.map(([id, name, summary, f, tests, unique = true]) =>
    tool({
      id, name, summary, group: "text", in: [TXT, { name: "unique", label: "Only list each once", kind: "bool", value: unique }],
      run: (i) => { const r = f(S(i)); return (i.unique ?? unique ? uniq(r) : r).join("\n"); },
      tests: tests.map(([a, b]) => [{ text: a, unique }, b]),
    }),
  ),
  tool({
    id: "text.change-case", name: "Change Case", summary: "camelCase, PascalCase, snake_case, kebab-case, CONSTANT_CASE, Title, Sentence or slug — line by line.", group: "text",
    in: [TXT, { name: "style", kind: "choice", options: Object.keys(CASES), value: "camel" }],
    run: (i) => lines(S(i)).map(CASES[i.style] ?? CASES.camel).join("\n"),
    tests: [[{ text: "hello world-foo", style: "camel" }, "helloWorldFoo"], [{ text: "parseHTTPResponse2x", style: "snake" }, "parse_http_response2x"], [{ text: "Crème Brûlée!", style: "slug" }, "creme-brulee"], [{ text: "XML parser", style: "constant" }, "XML_PARSER"]],
  }),
  tool({
    id: "text.align-columns", name: "Align Columns", summary: "Line up delimited text (CSV, ;, |, tab) into neat columns.", group: "text",
    in: [TXT, { name: "sep", label: "Separator", kind: "choice", options: [",", ";", "|", "tab"], value: "," }],
    run: (i) => {
      const sep = i.sep === "tab" ? "\t" : String(i.sep ?? ","), rows = lines(S(i)).map((l) => l.split(sep).map((c) => c.trim())), w: number[] = [];
      rows.forEach((r) => r.forEach((c, j) => (w[j] = Math.max(w[j] ?? 0, [...c].length))));
      return rows.map((r) => r.map((c, j) => c + " ".repeat(w[j] - [...c].length)).join("  ").trimEnd()).join("\n");
    },
    tests: [[{ text: "name,qty\napple,12\nfig,3", sep: "," }, "name   qty\napple  12\nfig    3"], [{ text: "a|bb\nccc|d", sep: "|" }, "a    bb\nccc  d"]],
  }),
  tool({
    id: "text.compare-lists", name: "Compare Two Lists", summary: "Lines in both lists, only in A, or only in B (order kept, no sorting needed).", group: "text",
    in: [{ name: "a", label: "List A", kind: "long" }, { name: "b", label: "List B", kind: "long" }, { name: "mode", kind: "choice", options: ["in both", "only in A", "only in B"], value: "in both" }],
    run: (i) => {
      const a = lines(S(i, "a")).filter(Boolean), b = lines(S(i, "b")).filter(Boolean), A = new Set(a), B = new Set(b);
      return uniq(i.mode === "only in B" ? b.filter((x) => !A.has(x)) : i.mode === "only in A" ? a.filter((x) => !B.has(x)) : a.filter((x) => B.has(x))).join("\n");
    },
    tests: [[{ a: "x\ny\nz", b: "z\nw\nx", mode: "in both" }, "x\nz"], [{ a: "x\ny\nz", b: "z\nw\nx", mode: "only in A" }, "y"], [{ a: "x", b: "x\nw", mode: "only in B" }, "w"]],
  }),
  tool({
    id: "text.count-matches", name: "Count Occurrences", summary: "How many times a pattern (regular expression) occurs.", group: "text",
    in: [TXT, { name: "pattern", hint: "e.g. \\bthe\\b" }, { name: "ignoreCase", label: "Ignore case", kind: "bool", value: false }],
    run: (i) => (S(i).match(new RegExp(S(i, "pattern"), i.ignoreCase ? "gi" : "g")) ?? []).filter((m) => m !== "").length,
    tests: [[{ text: "The cat and the hat", pattern: "\\bthe\\b", ignoreCase: true }, 2], [{ text: "aaa", pattern: "x" }, 0]],
  }),
  tool({
    id: "text.regex-extract", name: "Extract Regex Matches", summary: "List every match of a regular expression (or of its first group).", group: "text",
    in: [TXT, { name: "pattern" }, { name: "group", label: "Group (0 = whole match)", kind: "number", value: 0 }],
    run: (i) => all(S(i), new RegExp(S(i, "pattern"), "g"), Number(i.group ?? 0)).filter((m) => m !== undefined && m !== "").join("\n"),
    tests: [[{ text: "id=12, id=7", pattern: "id=(\\d+)", group: 1 }, "12\n7"], [{ text: "a1b22", pattern: "\\d+" }, "1\n22"]],
  }),
  tool({
    id: "text.head", name: "First N Lines", summary: "Keep only the first N lines.", group: "text",
    in: [TXT, { name: "lines", kind: "number", value: 10 }],
    run: (i) => lines(S(i)).slice(0, Math.max(0, Number(i.lines ?? 10))).join("\n"),
    tests: [[{ text: "1\n2\n3", lines: 2 }, "1\n2"], [{ text: "1", lines: 5 }, "1"]],
  }),
  tool({
    id: "text.tail", name: "Last N Lines", summary: "Keep only the last N lines (handy for logs).", group: "text",
    in: [TXT, { name: "lines", kind: "number", value: 10 }],
    run: (i) => { const l = lines(S(i).replace(/\r?\n$/, "")), n = Math.max(0, Number(i.lines ?? 10)); return n ? l.slice(-n).join("\n") : ""; },
    tests: [[{ text: "1\n2\n3\n", lines: 2 }, "2\n3"], [{ text: "a\nb", lines: 0 }, ""]],
  }),
  tool({
    id: "text.join-lines", name: "Join Lines", summary: "Join all lines into one with a delimiter (list → CSV).", group: "text",
    in: [TXT, { name: "delim", label: "Delimiter", kind: "choice", options: [",", ";", "|", "space"], value: "," }],
    run: (i) => lines(S(i)).map((l) => l.trim()).filter(Boolean).join(i.delim === "space" ? " " : String(i.delim ?? ",")),
    tests: [[{ text: "a\n b\n\nc", delim: "," }, "a,b,c"], [{ text: "x\ny", delim: "space" }, "x y"]],
  }),
  T("text.number-lines", "Add Line Numbers", "Number every line.", TRANSFORMS["number lines"], [["a\nb", "1 a\n2 b"], ["a\nb\nc\nd\ne\nf\ng\nh\ni\nj", " 1 a\n 2 b\n 3 c\n 4 d\n 5 e\n 6 f\n 7 g\n 8 h\n 9 i\n10 j"]]),
  T("text.remove-empty-lines", "Remove Empty Lines", "Drop blank and whitespace-only lines.", TRANSFORMS["remove empty lines"], [["a\n\n  \nb", "a\nb"], ["\n\n", ""]]),
  T("text.trim-lines", "Trim Whitespace", "Strip spaces at the start and end of every line.", TRANSFORMS["trim lines"], [["  a \n\tb  ", "a\nb"], ["\u00a0x\u00a0", "x"]]),
  T("text.squeeze-spaces", "Collapse Extra Spaces", "Turn runs of spaces and tabs into a single space.", TRANSFORMS["collapse spaces"], [["a   b\t\tc\nd  e", "a b c\nd e"], ["x \t y\n\nz", "x y\n\nz"]]),
  T("text.strip-diacritics", "Remove Accents", "café → cafe, Straße → Strasse.", stripAccents, [["Crème brûlée à Zürich", "Creme brulee a Zurich"], ["Straße Łódź", "Strasse Lodz"]]),
  tool({
    id: "text.tabs-to-spaces", name: "Tabs to Spaces", summary: "Expand tabs to spaces at proper tab stops.", group: "text",
    in: [TXT, { name: "width", kind: "number", value: 4 }],
    run: (i) => { const w = Math.max(1, Number(i.width ?? 4)); return lines(S(i)).map((l) => { let o = ""; for (const c of l) o += c === "\t" ? " ".repeat(w - (o.length % w)) : c; return o; }).join("\n"); },
    tests: [[{ text: "a\tb\n\tc", width: 4 }, "a   b\n    c"], [{ text: "abcd\te", width: 4 }, "abcd    e"]],
  }),
  tool({
    id: "text.wrap", name: "Wrap Lines", summary: "Wrap long lines at a width, breaking between words.", group: "text",
    in: [TXT, { name: "width", kind: "number", value: 80 }],
    run: (i) => wrapText(S(i), Math.max(1, Number(i.width ?? 80))),
    tests: [[{ text: "the quick brown fox jumps", width: 10 }, "the quick\nbrown fox\njumps"], [{ text: "supercalifragilistic is long", width: 5 }, "supercalifragilistic\nis\nlong"]],
  }),
  tool({
    id: "text.url-codec", name: "URL Encode / Decode", summary: "Percent-encode text for URLs, or decode it back.", group: "encode",
    in: [TXT, { name: "mode", kind: "choice", options: ["encode", "decode"], value: "decode" }],
    run: (i) => (i.mode === "encode" ? encodeURIComponent(S(i)) : TRANSFORMS["url decode"](S(i))),
    tests: [[{ text: "a%20b%26c%3D%C3%A9+d", mode: "decode" }, "a b&c=é d"], [{ text: "a b&é", mode: "encode" }, "a%20b%26%C3%A9"]],
  }),
  tool({
    id: "text.random-lines", name: "Pick Random Lines", summary: "Draw N random lines (raffle, sample); give a seed to repeat a draw.", group: "text",
    in: [TXT, { name: "count", kind: "number", value: 1 }, { name: "seed", kind: "number", hint: "optional" }],
    run: (i) => shuffle(lines(S(i)).filter((l) => l.trim()), rng(i.seed === undefined || i.seed === "" ? undefined : Number(i.seed))).slice(0, Math.max(1, Number(i.count ?? 1))).join("\n"),
    tests: [
      [{ text: "a\nb\nc\nd", count: 2, seed: 7 }, (o) => { const l = String(o).split("\n"); return l.length === 2 && new Set(l).size === 2 && l.every((x) => "abcd".includes(x)); }],
      [{ text: "only\n\n", count: 3 }, "only"],
    ],
  }),
  tool({
    id: "text.shuffle-lines", name: "Shuffle Lines", summary: "Put lines in random order; give a seed to repeat it.", group: "text",
    in: [TXT, { name: "seed", kind: "number", hint: "optional" }],
    run: (i) => shuffle(lines(S(i)), rng(i.seed === undefined || i.seed === "" ? undefined : Number(i.seed))).join("\n"),
    tests: [
      [{ text: "1\n2\n3\n4\n5\n6", seed: 42 }, (o) => String(o).split("\n").sort().join() === "1,2,3,4,5,6"],
      [{ text: "1\n2\n3\n4\n5\n6\n7\n8", seed: 1 }, (o) => o === shuffle([..."12345678"], rng(1)).join("\n") && o !== "1\n2\n3\n4\n5\n6\n7\n8"],
    ],
  }),
  T("text.show-invisibles", "Show Invisible Characters", "Reveal tabs, line endings, non-breaking and zero-width characters as visible symbols.",
    (s) => s.replace(/[\t\r \u00a0\u200b-\u200f\u2028\u2029\u2060\ufeff\u00ad\x00-\x08\x0b\x0c\x0e-\x1f\x7f]|\n/g, (c) => ({ "\t": "→", "\r": "␍", "\n": "↵\n", " ": "·", "\u00a0": "⍽" })[c] ?? `⟨U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}⟩`),
    [["a b\tc\r\nd", "a·b→c␍↵\nd"], ["x\u200by\u00a0z", "x⟨U+200B⟩y⍽z"]]),
  tool({
    id: "text.regex-from-examples", name: "Regex from Examples", summary: "Build a regular expression that matches exactly the given lines.", group: "dev",
    in: [TXT],
    run: (i) => regexFrom(uniq(lines(S(i)).filter(Boolean))),
    tests: [
      [{ text: "cat\ncar" }, "^ca[rt]$"],
      [{ text: "a\nab\nabc" }, "^a(?:bc?)?$"],
      [{ text: "1.5\n2+2" }, (o) => { const r = new RegExp(String(o)); return r.test("1.5") && r.test("2+2") && !r.test("1x5") && !r.test("2+22"); }],
    ],
  }),
  tool({
    id: "text.number-to-words", name: "Number to Words", summary: "Spell a whole number in English: 1234 → one thousand two hundred thirty-four.", group: "text",
    in: [{ name: "n", label: "Number", value: "1234" }],
    run: (i) => numberWords(String(i.n ?? "").trim()),
    tests: [[{ n: "1234" }, "one thousand two hundred thirty-four"], [{ n: "0" }, "zero"], [{ n: "-1000017" }, "minus one million seventeen"], [{ n: "999999999999999" }, "nine hundred ninety-nine trillion nine hundred ninety-nine billion nine hundred ninety-nine million nine hundred ninety-nine thousand nine hundred ninety-nine"]],
  }),
  tool({
    id: "text.roman", name: "Roman Numerals", summary: "Convert 1–3999 to Roman numerals and back.", group: "number",
    in: [{ name: "value", value: "2026" }],
    run: (i) => roman(String(i.value ?? "").trim()),
    tests: [[{ value: "2026" }, "MMXXVI"], [{ value: "mcmxciv" }, "1994"], [{ value: "3999" }, "MMMCMXCIX"], [{ value: "IIII" }, "Not a valid Roman numeral (1–3999)"]],
  }),
];

export function wrapText(s: string, width: number) {
  return lines(s).map((l) => {
    const out: string[] = [];
    let cur = "";
    for (const w of l.split(/[ \t]+/).filter(Boolean)) {
      if (cur && cur.length + 1 + w.length > width) (out.push(cur), (cur = w));
      else cur = cur ? `${cur} ${w}` : w;
    }
    return [...out, cur].join("\n");
  }).join("\n");
}

const esc = (c: string) => c.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&");
type Trie = { end: boolean; kids: Map<string, Trie> };
/** Lines → trie → regex: shared prefixes factored, single-char leaves merged into a class, optional tails as `?`. */
function regexFrom(list: string[]) {
  const root: Trie = { end: false, kids: new Map() };
  for (const s of list) { let n = root; for (const c of s) { if (!n.kids.has(c)) n.kids.set(c, { end: false, kids: new Map() }); n = n.kids.get(c)!; } n.end = true; }
  const re = (n: Trie): string => {
    const leaves: string[] = [], alts: string[] = [];
    for (const [c, k] of [...n.kids].sort(([a], [b]) => (a < b ? -1 : 1))) (k.end && !k.kids.size ? leaves : alts).push(k.end && !k.kids.size ? esc(c) : esc(c) + re(k));
    if (leaves.length) alts.unshift(leaves.length > 1 ? `[${leaves.join("")}]` : leaves[0]);
    if (!alts.length) return "";
    const single = alts.length === 1 && ([...alts[0]].length === 1 || /^\\.$|^\[[^\]]*\]$/.test(alts[0]));
    const body = alts.length > 1 ? `(?:${alts.join("|")})` : alts[0];
    return n.end ? (single || alts.length > 1 ? `${body}?` : `(?:${body})?`) : body;
  };
  return `^${re(root)}$`;
}

const ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = "  twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const SCALES = ["", " thousand", " million", " billion", " trillion"];
function numberWords(s: string) {
  if (!/^-?\d{1,15}$/.test(s)) return "Enter a whole number up to 15 digits";
  const n = BigInt(s), neg = n < 0n;
  let v = neg ? -n : n;
  if (v === 0n) return "zero";
  const under1000 = (x: number) => {
    const h = Math.floor(x / 100), r = x % 100, p: string[] = [];
    if (h) p.push(`${ONES[h]} hundred`);
    if (r) p.push(r < 20 ? ONES[r] : TENS[Math.floor(r / 10)] + (r % 10 ? `-${ONES[r % 10]}` : ""));
    return p.join(" ");
  };
  const parts: string[] = [];
  for (let i = 0; v > 0n; i++, v /= 1000n) { const c = Number(v % 1000n); if (c) parts.unshift(under1000(c) + SCALES[i]); }
  return (neg ? "minus " : "") + parts.join(" ");
}

const RN: [number, string][] = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
function roman(s: string) {
  if (/^\d+$/.test(s)) { let n = Number(s), o = ""; if (n < 1 || n > 3999) return "Enter 1–3999"; for (const [v, r] of RN) while (n >= v) (o += r), (n -= v); return o; }
  const u = s.toUpperCase();
  if (!u || !/^M{0,3}(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$/.test(u)) return "Not a valid Roman numeral (1–3999)";  // error-ok: a regex test or fixed label, not an error message
  let n = 0, k = 0;
  for (const [v, r] of RN) while (u.startsWith(r, k)) (n += v), (k += r.length);
  return String(n);
}
