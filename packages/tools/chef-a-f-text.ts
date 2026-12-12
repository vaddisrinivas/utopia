import AffineCipherEncode from "cyberchef/src/core/operations/AffineCipherEncode.mjs";
import AffineCipherDecode from "cyberchef/src/core/operations/AffineCipherDecode.mjs";
import AtbashCipher from "cyberchef/src/core/operations/AtbashCipher.mjs";
import CetaceanCipherEncode from "cyberchef/src/core/operations/CetaceanCipherEncode.mjs";
import CetaceanCipherDecode from "cyberchef/src/core/operations/CetaceanCipherDecode.mjs";
import CaretMdecode from "cyberchef/src/core/operations/CaretMdecode.mjs";
import A1Z26CipherEncode from "cyberchef/src/core/operations/A1Z26CipherEncode.mjs";
import A1Z26CipherDecode from "cyberchef/src/core/operations/A1Z26CipherDecode.mjs";
import AlternatingCaps from "cyberchef/src/core/operations/AlternatingCaps.mjs";
import BaconCipherEncode from "cyberchef/src/core/operations/BaconCipherEncode.mjs";
import BaconCipherDecode from "cyberchef/src/core/operations/BaconCipherDecode.mjs";
import BifidCipherEncode from "cyberchef/src/core/operations/BifidCipherEncode.mjs";
import BifidCipherDecode from "cyberchef/src/core/operations/BifidCipherDecode.mjs";
import CitrixCTX1Encode from "cyberchef/src/core/operations/CitrixCTX1Encode.mjs";
import CitrixCTX1Decode from "cyberchef/src/core/operations/CitrixCTX1Decode.mjs";
import ConvertLeetSpeak from "cyberchef/src/core/operations/ConvertLeetSpeak.mjs";
import ConvertToNATOAlphabet from "cyberchef/src/core/operations/ConvertToNATOAlphabet.mjs";
import DefangIPAddresses from "cyberchef/src/core/operations/DefangIPAddresses.mjs";
import DefangURL from "cyberchef/src/core/operations/DefangURL.mjs";
import EscapeSmartCharacters from "cyberchef/src/core/operations/EscapeSmartCharacters.mjs";
import EscapeString from "cyberchef/src/core/operations/EscapeString.mjs";
import ExpandAlphabetRange from "cyberchef/src/core/operations/ExpandAlphabetRange.mjs";
import Filter from "cyberchef/src/core/operations/Filter.mjs";
import FromBraille from "cyberchef/src/core/operations/FromBraille.mjs";
import FromHTMLEntity from "cyberchef/src/core/operations/FromHTMLEntity.mjs";
import FromMorseCode from "cyberchef/src/core/operations/FromMorseCode.mjs";
import FromPunycode from "cyberchef/src/core/operations/FromPunycode.mjs";
import { chef } from "./cc";
import { str, tool, type Field, type Tool } from "./kit";
import { encode, outIn, withDefaults } from "./chef-a-f-lib";

// Classical ciphers, text transforms, escapes and text encodings.

const DELIMS: Record<string, string> = { Space: " ", Comma: ",", "Semi-colon": ";", Colon: ":", "Line feed": "\n", CRLF: "\r\n" };
const delimIn = (value = "Space"): Field => ({ name: "delimiter", kind: "choice", options: Object.keys(DELIMS), value });
const textIn: Field = { name: "input", kind: "long" };
/** Map each letter through f(index 0–25), keeping case and everything else. */
const words = (s: string) => s.replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").split(/[^\p{L}\p{N}]+/u).filter(Boolean);




function escapeUnicode(s: string, prefix: string, all: boolean, pad: number, upper: boolean) {
  return [...s].map((c) => {
    const n = c.codePointAt(0)!;
    if (!all && n < 128) return c;
    const units = prefix === "U+" ? [n] : c.split("").map((u) => u.charCodeAt(0)), h = (x: number) => { const t = x.toString(16).padStart(pad, "0"); return upper ? t.toUpperCase() : t; };
    return units.map((u) => prefix + h(u)).join("");
  }).join("");
}


const L1 = "nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml";
const GREEK = "Alpha Beta Gamma Delta Epsilon Zeta Eta Theta Iota Kappa Lambda Mu Nu Xi Omicron Pi Rho _ Sigma Tau Upsilon Phi Chi Psi Omega";
const OTHER = "quot 34 amp 38 apos 39 lt 60 gt 62 OElig 338 oelig 339 Scaron 352 scaron 353 Yuml 376 fnof 402 circ 710 tilde 732 sigmaf 962 thetasym 977 ensp 8194 emsp 8195 thinsp 8201 zwnj 8204 zwj 8205 lrm 8206 rlm 8207 ndash 8211 mdash 8212 lsquo 8216 rsquo 8217 sbquo 8218 ldquo 8220 rdquo 8221 bdquo 8222 dagger 8224 Dagger 8225 bull 8226 hellip 8230 permil 8240 prime 8242 Prime 8243 lsaquo 8249 rsaquo 8250 oline 8254 frasl 8260 euro 8364 trade 8482 larr 8592 uarr 8593 rarr 8594 darr 8595 harr 8596 forall 8704 part 8706 exist 8707 empty 8709 nabla 8711 isin 8712 notin 8713 ni 8715 prod 8719 sum 8721 minus 8722 lowast 8727 radic 8730 prop 8733 infin 8734 ang 8736 and 8743 or 8744 cap 8745 cup 8746 int 8747 there4 8756 sim 8764 cong 8773 asymp 8776 ne 8800 equiv 8801 le 8804 ge 8805 sub 8834 sup 8835 sube 8838 supe 8839 oplus 8853 otimes 8855 perp 8869 sdot 8901 loz 9674 spades 9824 clubs 9827 hearts 9829 diams 9830";
const ENTITIES: Record<string, number> = {};
L1.split(" ").forEach((n, i) => (ENTITIES[n] = 160 + i));
GREEK.split(" ").forEach((n, i) => { if (n !== "_") { ENTITIES[n] = 913 + i; ENTITIES[n.toLowerCase()] = 945 + i; } });
for (let a = OTHER.split(" "), i = 0; i < a.length; i += 2) ENTITIES[a[i]] = +a[i + 1];
function fuzzy(pattern: string, text: string) {
  const p = pattern.toLowerCase(), t = text.toLowerCase(), pos: number[] = [];
  let score = 0, j = 0;
  for (let i = 0; i < t.length && j < p.length; i++) {
    if (t[i] !== p[j]) continue;
    let s = 1;
    if (pos.length && pos[pos.length - 1] === i - 1) s += 5;
    if (i === 0 || /[\s_\-./\\]/.test(text[i - 1]) || (text[i] !== t[i] && text[i - 1] === t[i - 1])) s += 3;
    if (text[i] === pattern[j]) s += 1;
    score += s; pos.push(i); j++;
  }
  if (j < p.length) return undefined;
  return { score: score - Math.min(pos[0], 10) * 0.5 - (pos[pos.length - 1] - pos[0] + 1 - p.length) * 0.25, pos };
}

const fang = (s: string) => s.replace(/\[\.\]|\(\.\)|\{\.\}|\[dot\]|\(dot\)/gi, ".").replace(/\[:\/\/\]/g, "://").replace(/\[:\]/g, ":").replace(/\bhxxp/gi, (h) => (h[0] === "H" ? "HTTP" : "http")).replace(/\bfxp:/gi, "ftp:");
const NATO_P: Record<string, string> = { ".": "Stop", ",": "Comma", "-": "Hyphen", "/": "Slash", "?": "Question", "!": "Exclamation", "'": "Apostrophe", ":": "Colon", "(": "Bracket", ")": "Bracket", "@": "At", "&": "Ampersand", "=": "Equals", "+": "Plus" };
const cc = (Op: unknown, named: Record<string, unknown> = {}) => async (s: string) => { const r = await chef(Op as never, s, named); return typeof r === "string" ? r : str(r); };
const simple = (id: string, name: string, summary: string, run: (s: string) => string | Promise<string>, tests: [string, string][], group: Tool["group"] = "text"): Tool =>
  tool({ id, name, summary, group, in: [textIn], run: (i) => run(String(i.input ?? "")), tests: tests.map(([a, b]) => [{ input: a }, b]) });

export const tools: Tool[] = ([
  tool({
    id: "a1-z26-cipher-encode", name: "A1Z26 Cipher Encode", group: "crypto", summary: "Replace each letter with its position in the alphabet (A=1 … Z=26).", in: [textIn, delimIn()],
    run: (i) => chef(A1Z26CipherEncode as never, String(i.input ?? ""), { Delimiter: i.delimiter }) as Promise<string>,
    tests: [[{ input: "Hello world" }, "8 5 12 12 15 23 15 18 12 4"], [{ input: "a-z!", delimiter: "Comma" }, "1,26"]],
  }),
  tool({
    id: "a1-z26-cipher-decode", name: "A1Z26 Cipher Decode", group: "crypto", summary: "Turn numbers 1–26 back into letters.", in: [textIn, delimIn()],
    run: (i) => chef(A1Z26CipherDecode as never, String(i.input ?? ""), { Delimiter: i.delimiter }) as Promise<string>,
    tests: [[{ input: "8 5 12 12 15" }, "hello"], [{ input: "1;26", delimiter: "Semi-colon" }, "az"]],
  }),
  ...([true, false] as const).map((enc) => tool({
    id: enc ? "affine-cipher-encode" : "affine-cipher-decode", name: enc ? "Affine Cipher Encode" : "Affine Cipher Decode", group: "crypto",
    summary: enc ? "Affine cipher: each letter x becomes (a·x + b) mod 26." : "Undo an affine cipher given a and b.",
    in: [textIn, { name: "a", kind: "number", value: 1 }, { name: "b", kind: "number", value: 0 }],
    run: (i) => chef((enc ? AffineCipherEncode : AffineCipherDecode) as never, String(i.input ?? ""), { a: i.a, b: i.b }) as Promise<string>,
    tests: enc ? [[{ input: "AFFINE CIPHER", a: 5, b: 8 }, "IHHWVC SWFRCP"], [{ input: "Hi, there!", a: 3, b: 1 }, "Wz, gwnan!"]] : [[{ input: "IHHWVC SWFRCP", a: 5, b: 8 }, "AFFINE CIPHER"], [{ input: "Wz, gwnan!", a: 3, b: 1 }, "Hi, there!"]],
  })),
  simple("alternating-caps", "Alternating Caps", "aLtErNaTe letters between lower and upper case.", cc(AlternatingCaps), [["Hello world", "hElLo WoRlD"], ["ÄBC 1", "äBc 1"]]),
  simple("atbash-cipher", "Atbash Cipher", "Mirror the alphabet: A↔Z, B↔Y, …", cc(AtbashCipher), [["Hello World!", "Svool Dliow!"], ["Zz", "Aa"]], "crypto"),
  tool({
    id: "bacon-cipher-encode", name: "Bacon Cipher Encode", group: "crypto", summary: "Hide each letter as a five-symbol group of A/B (or 0/1), Francis Bacon's cipher.",
    in: [textIn, { name: "alphabet", kind: "choice", options: ["Standard (I=J and U=V)", "Complete"], value: "Standard (I=J and U=V)" }, { name: "symbols", kind: "choice", options: ["A/B", "0/1"], value: "A/B" }, { name: "invert", kind: "bool", value: false }],
    run: (i) => chef(BaconCipherEncode as never, String(i.input ?? ""), { Alphabet: i.alphabet, Translation: i.symbols, "Invert Translation": !!i.invert }) as Promise<string>,
    tests: [[{ input: "Hello" }, "AABBB AABAA ABABA ABABA ABBAB"], [{ input: "jl", alphabet: "Complete", symbols: "0/1", invert: true }, "10110 10100"]],
  }),
  tool({
    id: "bacon-cipher-decode", name: "Bacon Cipher Decode", group: "crypto", summary: "Read five-symbol A/B (or 0/1) groups back into letters.",
    in: [textIn, { name: "alphabet", kind: "choice", options: ["Standard (I=J and U=V)", "Complete"], value: "Standard (I=J and U=V)" }, { name: "symbols", kind: "choice", options: ["A/B", "0/1"], value: "A/B" }, { name: "invert", kind: "bool", value: false }],
    run: (i) => chef(BaconCipherDecode as never, String(i.input ?? ""), { Alphabet: i.alphabet, Translation: i.symbols, "Invert Translation": !!i.invert }) as Promise<string>,
    tests: [[{ input: "AABBB AABAA ABABA ABABA ABBAB" }, "HELLO"], [{ input: "10110 10100", alphabet: "Complete", symbols: "0/1", invert: true }, "JL"]],
  }),
  ...([true, false] as const).map((enc) => tool({
    id: enc ? "bifid-cipher-encode" : "bifid-cipher-decode", name: enc ? "Bifid Cipher Encode" : "Bifid Cipher Decode", group: "crypto",
    summary: enc ? "Bifid cipher: Polybius-square coordinates (from a keyword) mixed across the message." : "Decrypt a Bifid cipher with its keyword.",
    in: [textIn, { name: "keyword" }], run: (i) => chef((enc ? BifidCipherEncode : BifidCipherDecode) as never, String(i.input ?? ""), { Keyword: i.keyword }) as Promise<string>,
    tests: enc ? [[{ input: "FLEEATONCE", keyword: "BGWKZQPNDSIOAXEFCLUMTHYVR" }, "UAEOLWRINS"], [{ input: "Flee at once!", keyword: "BGWKZQPNDSIOAXEFCLUMTHYVR" }, "Uaeo lw rins!"]]
      : [[{ input: "UAEOLWRINS", keyword: "BGWKZQPNDSIOAXEFCLUMTHYVR" }, "FLEEATONCE"], [{ input: "Uaeo lw rins!", keyword: "BGWKZQPNDSIOAXEFCLUMTHYVR" }, "Flee at once!"]],
  })),
  tool({
    id: "caesar-box-cipher", name: "Caesar Box Cipher", group: "crypto", summary: "Write text into rows of a box and read it out by columns (apply again with the width to reverse).",
    in: [textIn, { name: "height", label: "Box height", kind: "number", value: 1 }],
    run: (i) => { const s = String(i.input ?? ""), h = Math.max(1, Number(i.height ?? 1)); let o = ""; for (let r = 0; r < h; r++) for (let j = r; j < s.length; j += h) o += s[j]; return o; },
    tests: [[{ input: "abcdefgh", height: 3 }, "adgbehcf"], [{ input: "Hello World", height: 4 }, "Hore llWdlo"]],
  }),
  tool({
    id: "caret-mdecode", name: "Caret/M-decode", group: "encode", summary: "Decode cat -v notation: ^X control characters and M- high bytes.",
    in: [textIn, outIn("UTF-8")],
    run: async (i) => encode(await chef(CaretMdecode as never, String(i.input ?? "")) as Uint8Array, i.output),
    tests: [[{ input: "^[[1mM-CM-)^[[0m" }, "\x1b[1mé\x1b[0m"], [{ input: "^@^?M-^A", output: "Hex" }, "007f81"]],
  }),
  simple("cetacean-cipher-encode", "Cetacean Cipher Encode", "Write text in whale: each character as 16 E/e sounds.", cc(CetaceanCipherEncode), [["a b", "EEEEEEEEEeeEEEEe EEEEEEEEEeeEEEeE"], ["Hi", "EEEEEEEEEeEEeEEEEEEEEEEEEeeEeEEe"]], "crypto"),
  simple("cetacean-cipher-decode", "Cetacean Cipher Decode", "Translate whale (16 E/e per character) back to text.", cc(CetaceanCipherDecode), [["EEEEEEEEEeeEEEEe EEEEEEEEEeeEEEeE", "a b"], ["EEEEEEEEEeEEeEEEEEEEEEEEEeeEeEEe", "Hi"]], "crypto"),
  simple("citrix-ctx1-encode", "Citrix CTX1 Encode", "Obfuscate a password the way Citrix CTX1 does.", cc(CitrixCTX1Encode), [["a", "MEGB"], ["pass", "NFHALEBBMHGCLEBB"]], "crypto"),
  simple("citrix-ctx1-decode", "Citrix CTX1 Decode", "Recover a password from Citrix CTX1 obfuscation.", cc(CitrixCTX1Decode), [["MEGB", "a"], ["NFHALEBBMHGCLEBB", "pass"]], "crypto"),
  simple("constant-case", "CONSTANT_CASE", "Convert text to CONSTANT_CASE.", (s) => words(s).join("_").toUpperCase(), [["hello world", "HELLO_WORLD"], ["parseHTTPResponse v2", "PARSE_HTTP_RESPONSE_V2"]]),
  simple("dot-case", "dot.case", "Convert text to dot.case.", (s) => words(s).join(".").toLowerCase(), [["Hello World", "hello.world"], ["myVariable-name_x", "my.variable.name.x"]]),
  tool({
    id: "convert-leet-speak", name: "Convert Leet Speak", group: "text", summary: "Turn text into l33t sp34k, or back.",
    in: [textIn, { name: "direction", kind: "choice", options: ["To Leet Speak", "From Leet Speak"], value: "To Leet Speak" }],
    run: (i) => chef(ConvertLeetSpeak as never, String(i.input ?? ""), { Direction: i.direction }) as Promise<string>,
    tests: [[{ input: "leet speak" }, "l337 5p34k"], [{ input: "h3ll0 w0rld 6", direction: "From Leet Speak" }, "hello world 6"]],
  }),
  simple("convert-to-natoalphabet", "Convert to NATO Alphabet", "Spell text with the NATO phonetic alphabet.",
    async (s) => (await cc(ConvertToNATOAlphabet)(s)).trim().replace(/(?<= |^)[^\w\s](?= |$)/g, (c) => NATO_P[c] ?? c),
    [["SOS", "Sierra Oscar Sierra"], ["Hi 7!", "Hotel India  Seven Exclamation"]]),
  simple("escape-smart-characters", "Escape Smart Characters", "Replace curly quotes, dashes, ellipses and odd spaces with plain ASCII.",
    async (s) => (await cc(EscapeSmartCharacters)(s)).replace(/[\u200b\ufeff]/g, ""),
    [["“It’s—fine…”", "\"It's--fine...\""], ["a\u00a0–\u200bb", "a -b"]]),
  tool({
    id: "escape-string", name: "Escape String", group: "dev", summary: "Escape special characters for use inside a string literal.",
    in: [textIn, { name: "level", label: "Escape level", kind: "choice", options: ["Special chars", "Everything", "Minimal"], value: "Special chars" },
      { name: "quote", label: "Escape quote", kind: "choice", options: ["Single", "Double", "Backtick"], value: "Single" }, { name: "json", label: "JSON compatible", kind: "bool", value: false },
      { name: "es6", label: "ES6 compatible", kind: "bool", value: true }, { name: "upper", label: "Uppercase hex", kind: "bool", value: false }],
    run: (i) => chef(EscapeString as never, String(i.input ?? ""), { "Escape level": i.level, "Escape quote": i.quote, "JSON compatible": !!i.json, "ES6 compatible": i.es6 !== false, "Uppercase hex": !!i.upper }) as Promise<string>,
    tests: [
      [{ input: "Don't stop\nmé\t\u0001😀" }, "Don\\'t stop\\nm\\xe9\\t\\x01\\u{1f600}"],
      [{ input: "\"A\"\u000b", quote: "Double", json: true, upper: true }, "\"\\\"A\\\"\\u000B\""],
      [{ input: "ab", level: "Everything" }, "\\x61\\x62"],
    ],
  }),
  tool({
    id: "escape-unicode-characters", name: "Escape Unicode Characters", group: "encode", summary: "Write characters as \\uXXXX, %uXXXX or U+XXXX escapes.",
    in: [textIn, { name: "prefix", kind: "choice", options: ["\\u", "%u", "U+"], value: "\\u" }, { name: "all", label: "Encode all characters", kind: "bool", value: false },
      { name: "padding", kind: "number", value: 4 }, { name: "upper", label: "Uppercase hex", kind: "bool", value: true }],
    run: (i) => escapeUnicode(String(i.input ?? ""), i.prefix ?? "\\u", !!i.all, Number(i.padding ?? 4), i.upper !== false),
    tests: [[{ input: "σου 1" }, "\\u03C3\\u03BF\\u03C5 1"], [{ input: "A😀", prefix: "U+", all: true, upper: false }, "U+0041U+1f600"], [{ input: "😀", prefix: "%u" }, "%uD83D%uDE00"]],
  }),
  tool({
    id: "expand-alphabet-range", name: "Expand Alphabet Range", group: "text", summary: "Expand ranges like a-z or 0-9 into every character they cover.",
    in: [{ name: "input", value: "a-z" }, { name: "delimiter", value: "" }],
    run: (i) => chef(ExpandAlphabetRange as never, String(i.input ?? ""), { Delimiter: i.delimiter }) as Promise<string>,
    tests: [[{ input: "a-e" }, "abcde"], [{ input: "x-zA-C0-2_", delimiter: "," }, "x,y,z,A,B,C,0,1,2,_"]],
  }),
  tool({
    id: "fang-url", name: "Fang URL", group: "network", summary: "Undo defanging: hxxp → http, [.] → ., [://] → ://.", in: [textIn],
    run: (i) => fang(String(i.input ?? "")),
    tests: [[{ input: "hxxps[://]example[.]com/a(.)b" }, "https://example.com/a.b"], [{ input: "8[.]8{.}8[dot]8 HXXP" }, "8.8.8.8 HTTP"]],
  }),
  tool({
    id: "defang-url", name: "Defang URL", group: "network", summary: "Make URLs and domains unclickable: hxxp, [.] and [://].",
    in: [textIn, { name: "dots", label: "Escape dots", kind: "bool", value: true }, { name: "http", label: "Escape http", kind: "bool", value: true }, { name: "slashes", label: "Escape ://", kind: "bool", value: true }],
    run: (i) => chef(DefangURL as never, String(i.input ?? ""), { "Escape dots": i.dots !== false, "Escape http": i.http !== false, "Escape ://": i.slashes !== false }) as Promise<string>,
    tests: [[{ input: "Visit https://example.com/a.html or evil.co.uk now." }, "Visit hxxps[://]example[.]com/a[.]html or evil[.]co[.]uk now."], [{ input: "http://x.org", dots: false }, "hxxp[://]x.org"]],
  }),
  tool({
    id: "defang-ipaddresses", name: "Defang IP Addresses", group: "network", summary: "Make IPv4 and IPv6 addresses unclickable ([.] and [:]).", in: [textIn],
    run: (i) => chef(DefangIPAddresses as never, String(i.input ?? "")) as Promise<string>,
    tests: [[{ input: "Hosts 192.168.0.1 and 2001:db8::1." }, "Hosts 192[.]168[.]0[.]1 and 2001[:]db8[:][:]1."], [{ input: "no ips 12:30" }, "no ips 12:30"]],
  }),
  tool({
    id: "filter", name: "Filter", group: "text", summary: "Keep (or drop) the parts of the input that match a regular expression.",
    in: [textIn, delimIn("Line feed"), { name: "regex", label: "Regex" }, { name: "invert", label: "Invert (drop matches)", kind: "bool", value: false }],
    run: (i) => chef(Filter as never, String(i.input ?? ""), { Delimiter: i.delimiter ?? "Line feed", Regex: i.regex, "Invert condition": !!i.invert }) as Promise<string>,
    tests: [[{ input: "apple\nbanana\ncherry", regex: "an" }, "banana"], [{ input: "a1,b,c2", delimiter: "Comma", regex: "\\d", invert: true }, "b"]],
  }),
  tool({
    id: "from-braille", name: "From Braille", group: "encode", summary: "Read Unicode Braille cells as text (Braille ASCII).", in: [textIn],
    run: (i) => chef(FromBraille as never, String(i.input ?? "")) as Promise<string>,
    tests: [[{ input: "⠓⠑⠇⠇⠕ ⠺⠕⠗⠇⠙" }, "HELLO WORLD"], [{ input: "⠼⠁⠃" }, "#AB"]],
  }),
  simple("from-case-insensitive-regex", "From Case Insensitive Regex", "Turn [aA][bB]-style patterns back into plain text.",
    (s) => s.replace(/\[(\p{L})(\p{L})\]/gu, (m, a: string, b: string) => (a.toLowerCase() === b.toLowerCase() && a !== b ? a : m)), [["[mM][oO][zZ][iI][lL][lL][aA]", "mozilla"], ["[aA]b[xy]", "ab[xy]"]], "dev"),
  simple("from-htmlentity", "From HTML Entity", "Decode HTML entities (&amp;, &eacute;, &#x41;, …) into characters.", cc(FromHTMLEntity), [["&lt;p&gt; &amp; &#x41;&#66; &eacute;&hellip;", "<p> & AB é…"], ["&notanentity; &Omega;&omega;", "&notanentity; Ωω"]], "encode"),
  simple("from-morse-code", "From Morse Code", "Decode Morse code (letters split by spaces, words by / or new lines).", cc(FromMorseCode, { "Word delimiter": "Forward slash" }), [["... --- ...", "SOS"], [".... .. / - .... . .-. . -.-.--", "HI THERE!"]], "encode"),
  tool({
    id: "from-punycode", name: "From Punycode", group: "encode", summary: "Decode Punycode (RFC 3492), optionally whole xn-- domain names.",
    in: [textIn, { name: "idn", label: "Internationalised domain name", kind: "bool", value: false }],
    run: (i) => chef(FromPunycode as never, String(i.input ?? "").trim(), { "Internationalised domain name": !!i.idn }) as Promise<string>,
    tests: [[{ input: "mnchen-3ya" }, "münchen"], [{ input: "3B-ww4c5e180e575a65lsy2b" }, "3年B組金八先生"], [{ input: "www.xn--bcher-kva.de", idn: true }, "www.bücher.de"]],
  }),
  tool({
    id: "fuzzy-match", name: "Fuzzy Match", group: "text", summary: "Find lines that contain the search letters in order, best matches first, with matched letters marked.",
    in: [{ name: "search" }, textIn, { name: "limit", label: "Max results", kind: "number", value: 20 }],
    run: (i) => {
      const q = String(i.search ?? "");
      const hits = String(i.input ?? "").split(/\r?\n/).map((line) => ({ line, m: fuzzy(q, line) })).filter((x) => x.m).sort((a, b) => b.m!.score - a.m!.score).slice(0, Number(i.limit ?? 20));
      return hits.map(({ line, m }) => `${m!.score.toFixed(1)}\t${[...line].map((c, k) => (m!.pos.includes(k) ? `[${c}]` : c)).join("")}`).join("\n") || "No matches";
    },
    tests: [[{ search: "fb", input: "foo bar\nfabulous\nbaz" }, "9.3\t[f]oo [b]ar\n6.8\t[f]a[b]ulous"], [{ search: "xyz", input: "abc" }, "No matches"]],
  }),
  tool({
    id: "email-normalizer", name: "Email Normalizer", group: "text", summary: "Normalise email addresses: lowercase, drop +tags, and Gmail dots, so duplicates match.",
    in: [{ name: "input", kind: "long", label: "Emails (one per line)" }, { name: "tags", label: "Remove +tags", kind: "bool", value: true }, { name: "gmailDots", label: "Remove dots for Gmail", kind: "bool", value: true }],
    run: (i) => String(i.input ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((e) => {
      const at = e.lastIndexOf("@");
      if (at < 1) return `${e} (invalid)`;
      let user = e.slice(0, at).toLowerCase(), dom = e.slice(at + 1).toLowerCase();
      if (dom === "googlemail.com") dom = "gmail.com";
      if (i.tags !== false) user = user.replace(/\+.*$/, "");
      if (i.gmailDots !== false && dom === "gmail.com") user = user.replace(/\./g, "");
      return `${user}@${dom}`;
    }).join("\n"),
    tests: [[{ input: "John.Doe+news@GoogleMail.com\nA.B+x@Example.org\nbad" }, "johndoe@gmail.com\na.b@example.org\nbad (invalid)"], [{ input: "a.b+c@gmail.com", tags: false }, "ab+c@gmail.com"]],
  }),
] as Tool[]).map(withDefaults);

