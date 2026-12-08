import { tool, type Tool } from "./kit";

// Unicode "fancy text": Mathematical Alphanumeric Symbols (U+1D400…) and friends. Some letters live elsewhere (the "holes").
type Style = { up?: number; low?: number; dig?: number; holes?: Record<string, number> };
const STYLES: Record<string, Style> = {
  bold: { up: 0x1d400, low: 0x1d41a, dig: 0x1d7ce },
  italic: { up: 0x1d434, low: 0x1d44e, holes: { h: 0x210e } },
  "bold italic": { up: 0x1d468, low: 0x1d482 },
  script: { up: 0x1d49c, low: 0x1d4b6, holes: { B: 0x212c, E: 0x2130, F: 0x2131, H: 0x210b, I: 0x2110, L: 0x2112, M: 0x2133, R: 0x211b, e: 0x212f, g: 0x210a, o: 0x2134 } },
  "bold script": { up: 0x1d4d0, low: 0x1d4ea },
  fraktur: { up: 0x1d504, low: 0x1d51e, holes: { C: 0x212d, H: 0x210c, I: 0x2111, R: 0x211c, Z: 0x2128 } },
  "bold fraktur": { up: 0x1d56c, low: 0x1d586 },
  "double-struck": { up: 0x1d538, low: 0x1d552, dig: 0x1d7d8, holes: { C: 0x2102, H: 0x210d, N: 0x2115, P: 0x2119, Q: 0x211a, R: 0x211d, Z: 0x2124 } },
  sans: { up: 0x1d5a0, low: 0x1d5ba, dig: 0x1d7e2 },
  "sans bold": { up: 0x1d5d4, low: 0x1d5ee, dig: 0x1d7ec },
  "sans italic": { up: 0x1d608, low: 0x1d622 },
  "sans bold italic": { up: 0x1d63c, low: 0x1d656 },
  monospace: { up: 0x1d670, low: 0x1d68a, dig: 0x1d7f6 },
  circled: { up: 0x24b6, low: 0x24d0, holes: { "0": 0x24ea, ...Object.fromEntries([..."123456789"].map((d, i) => [d, 0x2460 + i])) } },
  "circled filled": { up: 0x1f150, low: 0x1f150, holes: { "0": 0x24ff, ...Object.fromEntries([..."123456789"].map((d, i) => [d, 0x2776 + i])) } },
  squared: { up: 0x1f130, low: 0x1f130 },
  "squared filled": { up: 0x1f170, low: 0x1f170 },
  fullwidth: { up: 0xff21, low: 0xff41, dig: 0xff10, holes: { " ": 0x3000, "!": 0xff01, "?": 0xff1f, ".": 0xff0e, ",": 0xff0c } },
};
const map1 = (st: Style, c: string) => {
  const h = st.holes?.[c];
  if (h) return String.fromCodePoint(h);
  const n = c.charCodeAt(0);
  if (c >= "A" && c <= "Z" && st.up) return String.fromCodePoint(st.up + n - 65);
  if (c >= "a" && c <= "z" && st.low) return String.fromCodePoint(st.low + n - 97);
  if (c >= "0" && c <= "9" && st.dig) return String.fromCodePoint(st.dig + n - 48);
  return c;
};
export const stylize = (s: string, style: string) => Array.from(s, (c) => map1(STYLES[style], c)).join("");

const SMALL = "ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡxʏᴢ";
const smallCaps = (s: string) => s.replace(/[a-z]/gi, (c) => SMALL[c.toLowerCase().charCodeAt(0) - 97]);
const FLIP: Record<string, string> = Object.fromEntries(
  ("a ɐ b q c ɔ d p e ǝ f ɟ g ƃ h ɥ i ᴉ j ɾ k ʞ m ɯ n u p d q b r ɹ t ʇ u n v ʌ w ʍ y ʎ A ∀ B ꓭ C Ɔ D ꓷ E Ǝ F Ⅎ G ⅁ J ſ K ꓘ L ˥ M W P Ԁ Q Ό R ꓤ T ⊥ U ∩ V Λ W M Y ⅄ " +
    "1 Ɩ 2 ᄅ 3 Ɛ 4 ㄣ 5 ϛ 6 9 7 ㄥ 9 6 . ˙ , ' ' , \" „ ? ¿ ! ¡ ( ) ) ( [ ] ] [ { } } { < > > < _ ‾ & ⅋")
    .split(" ").reduce<[string, string][]>((acc, v, i, a) => (i % 2 ? acc : [...acc, [v, a[i + 1]]]), []),
);
const flip = (s: string) => Array.from(s, (c) => FLIP[c] ?? c).reverse().join("");
const UNFLIP: Record<string, string> = {};
for (const [k, v] of Object.entries(FLIP)) if (!(v in UNFLIP) || /[a-z]/.test(k)) UNFLIP[v] = k;
const MARKS: Record<string, string> = { strikethrough: "̶", "short stroke": "̵", slash: "̸", underline: "̲", "double underline": "̳" };
const mark = (s: string, m: string) => Array.from(s, (c) => (/\s/.test(c) ? c : c + m)).join("");

// Plain-text recovery: every styled code point maps back to its ASCII letter.
const PLAIN = new Map<string, string>();
for (const st of Object.values(STYLES)) for (const c of "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 !?.,") { const f = map1(st, c); if (f !== c && !PLAIN.has(f)) PLAIN.set(f, c); }
[...SMALL].forEach((c, i) => c !== "x" && PLAIN.set(c, String.fromCharCode(97 + i)));
export const toPlain = (s: string, upsideDown = false) => {
  let t = Array.from(s.replace(/[̵̶̷̸̲̳]/g, ""), (c) => PLAIN.get(c) ?? c).join("");
  if (upsideDown) t = Array.from(t, (c) => UNFLIP[c] ?? c).reverse().join("");
  return t;
};

const T = (id: string, name: string, summary: string, styles: string[], run: (s: string, style: string) => string, tests: [string, string, string?][]): Tool =>
  tool({
    id, name, summary, group: "text",
    in: [{ name: "text", kind: "long" }, ...(styles.length > 1 ? [{ name: "style", kind: "choice" as const, options: styles, value: styles[0] }] : [])],
    run: (i) => run(String(i.text ?? ""), String(i.style ?? styles[0])),
    tests: tests.map(([a, b, st]) => [{ text: a, ...(st && { style: st }) }, b]),
  });

export const tools: Tool[] = [
  T("bold-text-generator", "Bold Text", "Turn text into bold Unicode letters that paste anywhere.", ["bold", "sans bold"], stylize, [["Hi 2", "𝐇𝐢 𝟐"], ["Ok!", "𝗢𝗸!", "sans bold"]]),
  T("italic-text-generator", "Italic Text", "Turn text into italic Unicode letters.", ["italic", "bold italic", "sans italic", "sans bold italic"], stylize, [["hi", "ℎ𝑖"], ["Go", "𝑮𝒐", "bold italic"]]),
  T("cursive-text-generator", "Cursive Text", "Write in script (handwriting-style) Unicode letters.", ["script", "bold script"], stylize, [["Hello", "ℋℯ𝓁𝓁ℴ"], ["Ab", "𝓐𝓫", "bold script"]]),
  T("bubble-text", "Bubble Text", "Put letters and digits in circles.", ["circled", "circled filled"], stylize, [["ab 10", "ⓐⓑ ①⓪"], ["Go 1", "🅖🅞 ❶", "circled filled"]]),
  T("fancy-text-generator", "Fancy Text", "Restyle text in one of many Unicode fonts, or see them all.", ["all", ...Object.keys(STYLES), "small caps", "upside down"],
    (s, st) => (st === "all" ? [...Object.keys(STYLES), "small caps", "upside down"].map((k) => `${k}: ${k === "small caps" ? smallCaps(s) : k === "upside down" ? flip(s) : stylize(s, k)}`).join("\n") : st === "small caps" ? smallCaps(s) : st === "upside down" ? flip(s) : stylize(s, st)),
    [["Az", "𝔄𝔷", "fraktur"], ["R1", "ℝ𝟙", "double-struck"], ["ab", "ａｂ", "fullwidth"]]),
  T("small-caps-text", "Small Caps", "Swap lowercase letters for small capitals.", ["small caps"], smallCaps, [["Hello World", "ʜᴇʟʟᴏ ᴡᴏʀʟᴅ"], ["x-9", "x-9"]]),
  T("strikethrough-text", "Strikethrough Text", "Cross out (or underline) text with combining marks.", Object.keys(MARKS), (s, st) => mark(s, MARKS[st]), [["ab c", "a̶b̶ c̶"], ["a", "a̲", "underline"]]),
  T("upside-down-text", "Upside Down Text", "Flip text upside down (and back to front).", ["flip"], flip, [["hello", "ollǝɥ"], ["Why?", "¿ʎɥM"]]),
  tool({
    id: "fancy-to-plain-text", name: "Fancy Text to Plain", summary: "Turn bold, script, bubble, small-caps and other styled Unicode back into normal letters.", group: "text",
    in: [{ name: "text", kind: "long" }, { name: "upsideDown", label: "Text is upside down", kind: "bool", value: false }],
    run: (i) => toPlain(String(i.text ?? ""), !!i.upsideDown),
    tests: [[{ text: "𝐇𝐞𝐥𝐥𝐨 ℋℯ𝓁𝓁ℴ ⓐ① ʜɪ s̶" }, "Hello Hello a1 hi s"], [{ text: "ollǝɥ", upsideDown: true }, "hello"]],
  }),
];
