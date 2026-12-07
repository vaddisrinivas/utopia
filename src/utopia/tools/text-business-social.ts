import { file, lines, str, tool, utf8, type Bytes, type Field, type Inputs, type Tool } from "./kit";
import { misspellings } from "./text-business-write";

// Social posting helpers: captions, hashtags, threads, pre-publish review, post images and content calendars.
const TXT: Field = { name: "text", kind: "long" };
const S = (i: Inputs, k = "text") => String(i[k] ?? "");
const BLANK = "\u2800"; // braille blank: survives apps (like Instagram) that collapse empty lines
const LIMITS: Record<string, number> = { x: 280, threads: 500, bluesky: 300, mastodon: 500, instagram: 2200, tiktok: 4000, linkedin: 3000, facebook: 63206, youtube: 5000 };
const PLATFORM: Field = { name: "platform", kind: "choice", options: Object.keys(LIMITS), value: "instagram" };
const TAG = /(^|[^\w&#/])#([A-Za-z0-9_\u00C0-\uFFFF]*[A-Za-z_\u00C0-\uFFFF][A-Za-z0-9_\u00C0-\uFFFF]*)/g;
const URL_RE = /\bhttps?:\/\/[^\s<>"')\]]+[^\s<>"')\].,;:!?]/gi;

/** Length as X/Twitter counts it: links are 23, most non-Latin characters and emoji count 2. */
export const weighted = (s: string) => {
  const t = s.replace(URL_RE, "x".repeat(23));
  let n = 0;
  for (const c of t) { const p = c.codePointAt(0)!; n += p <= 4351 || (p >= 8192 && p <= 8205) || (p >= 8208 && p <= 8223) || (p >= 8242 && p <= 8247) ? 1 : 2; }
  return n;
};
const len = (s: string, platform: string) => (platform === "x" ? weighted(s) : [...s].length);
const tagsOf = (s: string) => Array.from(s.matchAll(TAG), (m) => `#${m[2]}`);

/** Packs text into posts no longer than `limit`, splitting at sentences, then words, then characters. */
function splitThread(text: string, limit: number, number: boolean, platform = "x") {
  const pieces = text.split(/\n\s*\n/).flatMap((p) => p.replace(/\s+/g, " ").trim().split(/(?<=[.!?…])\s+/)).filter(Boolean);
  const pack = (room: number) => {
    const posts: string[] = [];
    let cur = "";
    const fits = (s: string) => len(s, platform) <= room;
    for (const piece of pieces) {
      if (cur && fits(`${cur} ${piece}`)) { cur = `${cur} ${piece}`; continue; }
      if (cur) posts.push(cur);
      cur = "";
      for (const w of fits(piece) ? [piece] : piece.split(" ")) {
        if (!fits(w)) { if (cur) posts.push(cur); cur = ""; for (const ch of w) { if (!fits(cur + ch)) (posts.push(cur), (cur = "")); cur += ch; } continue; }
        if (cur && !fits(`${cur} ${w}`)) (posts.push(cur), (cur = w));
        else cur = cur ? `${cur} ${w}` : w;
      }
    }
    if (cur) posts.push(cur);
    return posts;
  };
  if (!number) return pack(limit);
  let digits = 1, posts = pack(limit - 4);
  while (String(posts.length).length !== digits) (digits = String(posts.length).length), (posts = pack(limit - 2 - 2 * digits));
  return posts.length === 1 ? posts : posts.map((p, k) => `${p} ${k + 1}/${posts.length}`);
}

// Content calendar dates are plain calendar days (UTC maths, no time zones).
const day = (iso: string) => { const d = new Date(`${iso}T00:00:00Z`); if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || Number.isNaN(+d)) throw new Error("Start date must be YYYY-MM-DD"); return d; };
const iso = (d: Date) => d.toISOString().slice(0, 10);
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function schedule(start: string, every: string, count: number) {
  const s = day(start), out: Date[] = [];
  for (let k = 0, d = new Date(s); out.length < count && k < 5000; k++) {
    if (every === "monthly") { const m = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + k, 1)), last = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 0)).getUTCDate(); m.setUTCDate(Math.min(s.getUTCDate(), last)); out.push(m); continue; }
    if (every !== "weekdays" || (d.getUTCDay() % 6 !== 0)) out.push(new Date(d));
    d.setUTCDate(d.getUTCDate() + (every === "weekly" ? 7 : every === "every 2 weeks" ? 14 : 1));
  }
  return out;
}
const icsEsc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
const fold = (l: string) => { const out: string[] = []; let cur = ""; for (const c of l) { if (utf8(cur + c).length > 75) (out.push(cur), (cur = ` ${c}`)); else cur += c; } return [...out, cur].join("\r\n"); };

// Post images are SVG: crisp at any size, tiny, and drawn without a raster engine.
const PRESETS: Record<string, [number, number]> = { "instagram square": [1080, 1080], "instagram portrait": [1080, 1350], story: [1080, 1920], "x / twitter": [1600, 900], linkedin: [1200, 627], facebook: [1200, 630], "youtube thumbnail": [1280, 720], pinterest: [1000, 1500] };
const xmlEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const hex = (s: string, d: string) => (/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.test(s.trim()) ? `#${s.trim().replace(/^#/, "")}` : d);
const wrapChars = (s: string, max: number) => s.split("\n").flatMap((p) => { const out: string[] = []; let cur = ""; for (const w of p.split(/\s+/).filter(Boolean)) { if (cur && (cur + " " + w).length > max) (out.push(cur), (cur = w)); else cur = cur ? `${cur} ${w}` : w; } return [...out, cur]; });
function socialSvg(title: string, sub: string, preset: string, bg: string, fg: string, gradient: boolean) {
  const [W, H] = PRESETS[preset] ?? PRESETS["instagram square"], pad = W * 0.08, avail = W - 2 * pad;
  let size = Math.round(W / 9), ls: string[] = [];
  for (; size > 18; size = Math.round(size * 0.9)) { ls = wrapChars(title, Math.max(4, Math.floor(avail / (size * 0.56)))); if (ls.length * size * 1.2 <= H * 0.55 && ls.every((l) => l.length * size * 0.56 <= avail)) break; }
  const sub2 = sub ? wrapChars(sub, Math.floor(avail / (size * 0.45 * 0.56))) : [], ss = Math.round(size * 0.45), block = ls.length * size * 1.2 + (sub2.length ? 24 + sub2.length * ss * 1.3 : 0);
  let y = (H - block) / 2 + size;
  const text = [`<text x="${W / 2}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-weight="700" font-size="${size}" fill="${fg}">${ls.map((l, k) => `<tspan x="${W / 2}" y="${Math.round(y + k * size * 1.2)}">${xmlEsc(l)}</tspan>`).join("")}</text>`];
  y += ls.length * size * 1.2 + 24 - size + ss;
  if (sub2.length) text.push(`<text x="${W / 2}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="${ss}" fill="${fg}" fill-opacity="0.85">${sub2.map((l, k) => `<tspan x="${W / 2}" y="${Math.round(y + k * ss * 1.3)}">${xmlEsc(l)}</tspan>`).join("")}</text>`);
  const fill = gradient ? "url(#g)" : bg, defs = gradient ? `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${bg}"/><stop offset="1" stop-color="${bg}" stop-opacity="0.6"/></linearGradient></defs>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${defs}<rect width="${W}" height="${H}" fill="${gradient ? "#000" : bg}"/>${gradient ? `<rect width="${W}" height="${H}" fill="${fill}"/>` : ""}${text.join("")}</svg>\n`;
}

export const tools: Tool[] = [
  tool({
    id: "thread-splitter", name: "Thread Splitter", summary: "Split long text into a numbered thread of posts that each fit the limit.", group: "text",
    in: [TXT, { name: "limit", kind: "number", value: 280 }, { name: "number", label: "Add 1/n numbering", kind: "bool", value: true }, { name: "platform", kind: "choice", options: ["x", "other"], value: "x" }],
    run: (i) => splitThread(S(i), Math.max(10, Number(i.limit ?? 280)), i.number !== false, String(i.platform ?? "x")).join("\n\n---\n\n"),
    tests: [
      [{ text: "First sentence here. Second one is a bit longer. Third.", limit: 30, number: true }, "First sentence here. 1/3\n\n---\n\nSecond one is a bit 2/3\n\n---\n\nlonger. Third. 3/3"],
      [{ text: "Short post.", limit: 280, number: true }, "Short post."],
      [{ text: "abcdefghijklmnop qrs", limit: 10, number: false, platform: "other" }, "abcdefghij\n\n---\n\nklmnop qrs"],
      [{ text: `${"word ".repeat(300)}end`, limit: 280, number: true }, (o) => { const p = String(o).split("\n\n---\n\n"); return p.length === 6 && p.every((x, k) => weighted(x) <= 280 && x.endsWith(` ${k + 1}/6`)); }],
    ],
  }),
  tool({
    id: "hashtag-formatter", name: "Hashtag Formatter", summary: "Turn words and phrases into clean, de-duplicated #hashtags.", group: "text",
    in: [{ name: "text", label: "Words or phrases (comma or line separated)", kind: "long" }, { name: "style", kind: "choice", options: ["CamelCase", "lowercase"], value: "CamelCase" }, { name: "max", label: "At most", kind: "number", value: 30 }, { name: "separator", kind: "choice", options: ["space", "new line"], value: "space" }],
    run: (i) => {
      const seen = new Set<string>(), out: string[] = [];
      for (const raw of S(i).split(/[,\n;]+/)) {
        const parts = raw.trim().replace(/^#/, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
        const tag = i.style === "lowercase" ? parts.join("").toLowerCase() : parts.map((w) => w[0].toUpperCase() + w.slice(1)).join("");
        if (!tag || /^\d+$/.test(tag) || seen.has(tag.toLowerCase())) continue;
        seen.add(tag.toLowerCase());
        out.push(`#${tag}`);
      }
      return out.slice(0, Math.max(1, Number(i.max ?? 30))).join(i.separator === "new line" ? "\n" : " ");
    },
    tests: [[{ text: "summer vibes, #beach day\nsummer-vibes, 2026, café life", style: "CamelCase" }, "#SummerVibes #BeachDay #CaféLife"], [{ text: "Small Business, small business, shop local", style: "lowercase", max: 1 }, "#smallbusiness"]],
  }),
  tool({
    id: "line-break-formatter", name: "Line Break Formatter", summary: "Keep blank lines in Instagram-style captions, or change line spacing.", group: "text",
    in: [TXT, { name: "mode", kind: "choice", options: ["keep blank lines", "single spacing", "double spacing"], value: "keep blank lines" }],
    run: (i) => {
      const ls = lines(S(i)).map((l) => l.replace(/[ \t]+$/, ""));
      if (i.mode === "single spacing") return ls.filter((l) => l.trim()).join("\n");
      if (i.mode === "double spacing") return ls.filter((l) => l.trim()).join("\n\n");
      return ls.join("\n").trim().replace(/\n\s*\n/g, `\n${BLANK}\n`);
    },
    tests: [[{ text: "Line one  \n\n\nLine two\n\nEnd" }, `Line one\n${BLANK}\nLine two\n${BLANK}\nEnd`], [{ text: "a\n\n\nb\nc", mode: "double spacing" }, "a\n\nb\n\nc"], [{ text: "a\n\n b", mode: "single spacing" }, "a\n b"]],
  }),
  tool({
    id: "caption-formatter", name: "Caption Formatter", summary: "Tidy a social caption: trim spacing, gather hashtags at the end, keep blank lines and check the length.", group: "text",
    in: [TXT, PLATFORM, { name: "tagsAtEnd", label: "Move hashtags to the end", kind: "bool", value: true }, { name: "keepBlank", label: "Keep blank lines (invisible spacer)", kind: "bool", value: false }],
    run: (i) => {
      let body = S(i).replace(/\r\n?/g, "\n");
      const tags = [...new Map(tagsOf(body).map((t) => [t.toLowerCase(), t])).values()];
      if (i.tagsAtEnd !== false && tags.length) body = body.replace(TAG, "$1").replace(/[ \t]+([.,!?])/g, "$1");
      body = lines(body).map((l) => l.replace(/[ \t]+/g, " ").trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
      let out = i.tagsAtEnd !== false && tags.length ? `${body}\n\n${tags.join(" ")}` : body;
      if (i.keepBlank) out = out.replace(/\n\n/g, `\n${BLANK}\n`);
      const p = String(i.platform ?? "instagram"), n = len(out, p);
      if (n > LIMITS[p]) throw new Error(`${n} characters: ${n - LIMITS[p]} over the ${p} limit of ${LIMITS[p]}`);
      return out;
    },
    tests: [
      [{ text: "  New drop!  #summer   is here #Sale \n\n\n\nShop now #summer ", platform: "instagram", tagsAtEnd: true }, "New drop! is here\n\nShop now\n\n#summer #Sale"],
      [{ text: "Hi\n\nthere #x", tagsAtEnd: false, keepBlank: true }, `Hi\n${BLANK}\nthere #x`],
      [{ text: `Read https://example.com/${"a".repeat(300)} #news`, platform: "x" }, `Read https://example.com/${"a".repeat(300)}\n\n#news`],
    ],
  }),
  tool({
    id: "review-before-publishing", name: "Review Before Publishing", summary: "Check a post before it goes out: length for the platform, hashtags, links, mentions, typos and leftovers.", group: "text",
    in: [TXT, PLATFORM],
    run: (i) => {
      const s = S(i), p = String(i.platform ?? "instagram"), n = len(s, p), limit = LIMITS[p], tags = tagsOf(s), links = s.match(URL_RE) ?? [], mentions = s.match(/(?:^|[^\w@.])@\w+/g)?.map((m) => m.trim().replace(/^[^@]+/, "")) ?? [], issues: string[] = [];
      if (n > limit) issues.push(`Too long: ${n - limit} characters over the ${limit} limit`);
      if (!s.trim()) issues.push("The post is empty");
      const maxTags = p === "instagram" ? 30 : p === "linkedin" ? 5 : p === "x" ? 3 : 10;
      if (tags.length > maxTags) issues.push(`${tags.length} hashtags; ${p} works best with ${maxTags} or fewer`);
      const dupTags = tags.filter((t, k) => tags.findIndex((x) => x.toLowerCase() === t.toLowerCase()) !== k);
      if (dupTags.length) issues.push(`Repeated hashtags: ${[...new Set(dupTags)].join(" ")}`);
      if (links.length && (p === "instagram" || p === "tiktok")) issues.push(`Links aren't clickable in ${p} captions`);
      for (const m of misspellings(s)) issues.push(`Spelling: "${m.word}" → "${m.fix}"`);
      for (const m of s.matchAll(/\b(\w+)\s+\1\b/gi)) if (!/^\d+$/.test(m[1])) issues.push(`Repeated word: "${m[0]}"`);
      for (const m of s.matchAll(/\b(TODO|TBD|FIXME|XXX|lorem ipsum|\[link\]|\[name\]|\{\{[^}]*\}\})/gi)) issues.push(`Leftover placeholder: "${m[0]}"`);
      if (/ {2,}/.test(s)) issues.push("Double spaces");
      const pairs: [string, string][] = [["(", ")"], ["[", "]"], ["“", "”"]];
      for (const [a, b] of pairs) if (s.split(a).length !== s.split(b).length) issues.push(`Unbalanced ${a}${b}`);
      if ((s.match(/"/g) ?? []).length % 2) issues.push('Unbalanced "quotes"');
      const caps = s.match(/\b[A-Z]{4,}\b/g)?.filter((w) => !/^(TODO|FIXME|HTTP|HTTPS)$/.test(w)) ?? [];
      if (caps.length > 2) issues.push(`Lots of ALL CAPS (${caps.length} words)`);
      return { platform: p, characters: n, limit, remaining: limit - n, hashtags: tags.length, mentions, links: links.length, ready: issues.length === 0, issues };
    },
    tests: [
      [{ text: "Big news! Our new shop opens tommorow. Visit https://shop.example.com #shop #Shop TODO", platform: "instagram" },
        { platform: "instagram", characters: 86, limit: 2200, remaining: 2114, hashtags: 2, mentions: [], links: 1, ready: false, issues: ["Repeated hashtags: #Shop", "Links aren't clickable in instagram captions", 'Spelling: "tommorow" → "tomorrow"', 'Leftover placeholder: "TODO"'] }],
      [{ text: `Thanks @ann for the help (and the coffee). ${"🎉".repeat(2)} https://example.com/${"a".repeat(80)}`, platform: "x" },
        { platform: "x", characters: 71, limit: 280, remaining: 209, hashtags: 0, mentions: ["@ann"], links: 1, ready: true, issues: [] }],
    ],
  }),
  tool({
    id: "social-image-maker", name: "Social Image Maker", summary: "Make a quote or announcement image sized for Instagram, Stories, X, LinkedIn and more (SVG).", group: "design",
    in: [{ name: "title", kind: "long", value: "Big news!" }, { name: "subtitle", kind: "long" }, { name: "preset", kind: "choice", options: Object.keys(PRESETS), value: "instagram square" }, { name: "background", value: "#2f9e72" }, { name: "color", label: "Text colour", value: "#ffffff" }, { name: "gradient", kind: "bool", value: false }],
    run: (i) => { const preset = String(i.preset ?? "instagram square"); return file(`${preset.replace(/[^a-z]+/g, "-")}.svg`, socialSvg(S(i, "title").trim() || " ", S(i, "subtitle").trim(), preset, hex(S(i, "background"), "#2f9e72"), hex(S(i, "color"), "#ffffff"), !!i.gradient), "image/svg+xml"); },
    tests: [
      [{ title: "Big news!", preset: "instagram square", background: "#123456", color: "#fff" }, file("instagram-square.svg", '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080" viewBox="0 0 1080 1080"><rect width="1080" height="1080" fill="#123456"/><text x="540" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-weight="700" font-size="120" fill="#fff"><tspan x="540" y="588">Big news!</tspan></text></svg>\n', "image/svg+xml")],
      [{ title: "A much longer headline that has to wrap over several lines <&>", subtitle: "Sale ends Friday", preset: "story", gradient: true, background: "nope" }, (o) => {
        const s = str((o as Bytes).data), ys = Array.from(s.matchAll(/y="(\d+)"/g), (m) => +m[1]);
        return (o as Bytes).name === "story.svg" && s.includes('width="1080" height="1920"') && s.includes("&lt;&amp;&gt;") && s.includes("url(#g)") && s.includes('stop-color="#2f9e72"') && (s.match(/<tspan/g) ?? []).length >= 4 && ys.every((y, k) => !k || y > ys[k - 1]) && ys.every((y) => y > 0 && y < 1920);
      }],
    ],
  }),
  tool({
    id: "build-a-content-or-booking-calendar", name: "Content / Booking Calendar", summary: "Lay out posts or bookings on a repeating schedule, as a table or a calendar file (.ics).", group: "time",
    in: [{ name: "start", label: "Start date", value: "2026-12-07", hint: "YYYY-MM-DD" }, { name: "every", kind: "choice", options: ["daily", "weekdays", "weekly", "every 2 weeks", "monthly"], value: "weekly" }, { name: "count", kind: "number", value: 4 },
      { name: "time", value: "09:00" }, { name: "minutes", label: "Length (minutes)", kind: "number", value: 30 }, { name: "items", label: "Titles (one per line, repeats)", kind: "long" }, { name: "format", kind: "choice", options: ["table", "ics"], value: "table" }],
    run: (i) => {
      const dates = schedule(S(i, "start").trim(), String(i.every ?? "weekly"), Math.min(1000, Math.max(1, Number(i.count ?? 4)))), titles = lines(S(i, "items")).map((l) => l.trim()).filter(Boolean);
      const t = S(i, "time").trim().match(/^(\d{1,2}):(\d{2})$/), hh = t ? +t[1] : 9, mm = t ? +t[2] : 0, dur = Math.max(0, Number(i.minutes ?? 30));
      const title = (k: number) => titles.length ? titles[k % titles.length] : `Slot ${k + 1}`, clock = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
      if (i.format !== "ics") return [`| # | Date | Day | Time | Title |`, `|---|---|---|---|---|`, ...dates.map((d, k) => `| ${k + 1} | ${iso(d)} | ${DOW[d.getUTCDay()]} | ${clock(hh * 60 + mm)}–${clock(hh * 60 + mm + dur)} | ${title(k).replace(/\|/g, "\\|")} |`)].join("\n");
      const stamp = (d: Date, m: number) => { const x = new Date(d.getTime() + m * 60000); return `${iso(x).replace(/-/g, "")}T${clock(x.getUTCHours() * 60 + x.getUTCMinutes()).replace(":", "")}00`; };
      const ev = dates.flatMap((d, k) => ["BEGIN:VEVENT", `UID:${iso(d)}-${k + 1}@utopia.local`, `DTSTAMP:${iso(dates[0]).replace(/-/g, "")}T000000Z`, `DTSTART:${stamp(d, hh * 60 + mm)}`, `DTEND:${stamp(d, hh * 60 + mm + dur)}`, fold(`SUMMARY:${icsEsc(title(k))}`), "END:VEVENT"]);
      return file("calendar.ics", ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Utopia//Calendar//EN", "CALSCALE:GREGORIAN", ...ev, "END:VCALENDAR", ""].join("\r\n"), "text/calendar");
    },
    tests: [
      [{ start: "2026-12-07", every: "weekly", count: 3, time: "09:00", minutes: 30, items: "Tip Tuesday\nBehind the scenes" }, "| # | Date | Day | Time | Title |\n|---|---|---|---|---|\n| 1 | 2026-12-07 | Mon | 09:00–09:30 | Tip Tuesday |\n| 2 | 2026-12-14 | Mon | 09:00–09:30 | Behind the scenes |\n| 3 | 2026-12-21 | Mon | 09:00–09:30 | Tip Tuesday |"],
      [{ start: "2026-01-31", every: "monthly", count: 3, time: "23:30", minutes: 60, items: "Rent, due" }, "| # | Date | Day | Time | Title |\n|---|---|---|---|---|\n| 1 | 2026-01-31 | Sat | 23:30–00:30 | Rent, due |\n| 2 | 2026-02-28 | Sat | 23:30–00:30 | Rent, due |\n| 3 | 2026-03-31 | Tue | 23:30–00:30 | Rent, due |"],
      [{ start: "2026-12-04", every: "weekdays", count: 2, time: "23:30", minutes: 60, items: "Call; prep, notes", format: "ics" }, file("calendar.ics", "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Utopia//Calendar//EN\r\nCALSCALE:GREGORIAN\r\nBEGIN:VEVENT\r\nUID:2026-12-04-1@utopia.local\r\nDTSTAMP:20261204T000000Z\r\nDTSTART:20261204T233000\r\nDTEND:20261205T003000\r\nSUMMARY:Call\\; prep\\, notes\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:2026-12-07-2@utopia.local\r\nDTSTAMP:20261204T000000Z\r\nDTSTART:20261207T233000\r\nDTEND:20261208T003000\r\nSUMMARY:Call\\; prep\\, notes\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n", "text/calendar")],
    ],
  }),
];
