// Text and character tools: glyph inspector, Shavian transliteration, word counter, meta tags.
import type { Tool } from "./kit";
import { bool, ch, long, S, T, txt } from "./devutil-lib";

// Unicode blocks: "start-end:Name" (hex), sorted.
const BLOCKS = "0-007f:Basic Latin|80-00ff:Latin-1 Supplement|100-017f:Latin Extended-A|180-024f:Latin Extended-B|250-02af:IPA Extensions|2b0-02ff:Spacing Modifier Letters|300-036f:Combining Diacritical Marks|370-03ff:Greek and Coptic|400-04ff:Cyrillic|500-052f:Cyrillic Supplement|530-058f:Armenian|590-05ff:Hebrew|600-06ff:Arabic|700-074f:Syriac|750-077f:Arabic Supplement|780-07bf:Thaana|7c0-07ff:NKo|800-083f:Samaritan|840-085f:Mandaic|860-086f:Syriac Supplement|870-089f:Arabic Extended-B|8a0-08ff:Arabic Extended-A|900-097f:Devanagari|980-09ff:Bengali|a00-0a7f:Gurmukhi|a80-0aff:Gujarati|b00-0b7f:Oriya|b80-0bff:Tamil|c00-0c7f:Telugu|c80-0cff:Kannada|d00-0d7f:Malayalam|d80-0dff:Sinhala|e00-0e7f:Thai|e80-0eff:Lao|f00-0fff:Tibetan|1000-109f:Myanmar|10a0-10ff:Georgian|1100-11ff:Hangul Jamo|1200-137f:Ethiopic|1380-139f:Ethiopic Supplement|13a0-13ff:Cherokee|1400-167f:Unified Canadian Aboriginal Syllabics|1680-169f:Ogham|16a0-16ff:Runic|1700-171f:Tagalog|1720-173f:Hanunoo|1740-175f:Buhid|1760-177f:Tagbanwa|1780-17ff:Khmer|1800-18af:Mongolian|18b0-18ff:Unified Canadian Aboriginal Syllabics Extended|1900-194f:Limbu|1950-197f:Tai Le|1980-19df:New Tai Lue|19e0-19ff:Khmer Symbols|1a00-1a1f:Buginese|1a20-1aaf:Tai Tham|1ab0-1aff:Combining Diacritical Marks Extended|1b00-1b7f:Balinese|1b80-1bbf:Sundanese|1bc0-1bff:Batak|1c00-1c4f:Lepcha|1c50-1c7f:Ol Chiki|1c80-1c8f:Cyrillic Extended-C|1c90-1cbf:Georgian Extended|1cc0-1ccf:Sundanese Supplement|1cd0-1cff:Vedic Extensions|1d00-1d7f:Phonetic Extensions|1d80-1dbf:Phonetic Extensions Supplement|1dc0-1dff:Combining Diacritical Marks Supplement|1e00-1eff:Latin Extended Additional|1f00-1fff:Greek Extended|2000-206f:General Punctuation|2070-209f:Superscripts and Subscripts|20a0-20cf:Currency Symbols|20d0-20ff:Combining Diacritical Marks for Symbols|2100-214f:Letterlike Symbols|2150-218f:Number Forms|2190-21ff:Arrows|2200-22ff:Mathematical Operators|2300-23ff:Miscellaneous Technical|2400-243f:Control Pictures|2440-245f:Optical Character Recognition|2460-24ff:Enclosed Alphanumerics|2500-257f:Box Drawing|2580-259f:Block Elements|25a0-25ff:Geometric Shapes|2600-26ff:Miscellaneous Symbols|2700-27bf:Dingbats|27c0-27ef:Miscellaneous Mathematical Symbols-A|27f0-27ff:Supplemental Arrows-A|2800-28ff:Braille Patterns|2900-297f:Supplemental Arrows-B|2980-29ff:Miscellaneous Mathematical Symbols-B|2a00-2aff:Supplemental Mathematical Operators|2b00-2bff:Miscellaneous Symbols and Arrows|2c00-2c5f:Glagolitic|2c60-2c7f:Latin Extended-C|2c80-2cff:Coptic|2d00-2d2f:Georgian Supplement|2d30-2d7f:Tifinagh|2d80-2ddf:Ethiopic Extended|2de0-2dff:Cyrillic Extended-A|2e00-2e7f:Supplemental Punctuation|2e80-2eff:CJK Radicals Supplement|2f00-2fdf:Kangxi Radicals|2ff0-2fff:Ideographic Description Characters|3000-303f:CJK Symbols and Punctuation|3040-309f:Hiragana|30a0-30ff:Katakana|3100-312f:Bopomofo|3130-318f:Hangul Compatibility Jamo|3190-319f:Kanbun|31a0-31bf:Bopomofo Extended|31c0-31ef:CJK Strokes|31f0-31ff:Katakana Phonetic Extensions|3200-32ff:Enclosed CJK Letters and Months|3300-33ff:CJK Compatibility|3400-4dbf:CJK Unified Ideographs Extension A|4dc0-4dff:Yijing Hexagram Symbols|4e00-9fff:CJK Unified Ideographs|a000-a48f:Yi Syllables|a490-a4cf:Yi Radicals|a4d0-a4ff:Lisu|a500-a63f:Vai|a640-a69f:Cyrillic Extended-B|a6a0-a6ff:Bamum|a700-a71f:Modifier Tone Letters|a720-a7ff:Latin Extended-D|a800-a82f:Syloti Nagri|a830-a83f:Common Indic Number Forms|a840-a87f:Phags-pa|a880-a8df:Saurashtra|a8e0-a8ff:Devanagari Extended|a900-a92f:Kayah Li|a930-a95f:Rejang|a960-a97f:Hangul Jamo Extended-A|a980-a9df:Javanese|a9e0-a9ff:Myanmar Extended-B|aa00-aa5f:Cham|aa60-aa7f:Myanmar Extended-A|aa80-aadf:Tai Viet|aae0-aaff:Meetei Mayek Extensions|ab00-ab2f:Ethiopic Extended-A|ab30-ab6f:Latin Extended-E|ab70-abbf:Cherokee Supplement|abc0-abff:Meetei Mayek|ac00-d7af:Hangul Syllables|d7b0-d7ff:Hangul Jamo Extended-B|d800-db7f:High Surrogates|db80-dbff:High Private Use Surrogates|dc00-dfff:Low Surrogates|e000-f8ff:Private Use Area|f900-faff:CJK Compatibility Ideographs|fb00-fb4f:Alphabetic Presentation Forms|fb50-fdff:Arabic Presentation Forms-A|fe00-fe0f:Variation Selectors|fe10-fe1f:Vertical Forms|fe20-fe2f:Combining Half Marks|fe30-fe4f:CJK Compatibility Forms|fe50-fe6f:Small Form Variants|fe70-feff:Arabic Presentation Forms-B|ff00-ffef:Halfwidth and Fullwidth Forms|fff0-ffff:Specials|10000-1007f:Linear B Syllabary|10080-100ff:Linear B Ideograms|10100-1013f:Aegean Numbers|10140-1018f:Ancient Greek Numbers|10190-101cf:Ancient Symbols|101d0-101ff:Phaistos Disc|10280-1029f:Lycian|102a0-102df:Carian|102e0-102ff:Coptic Epact Numbers|10300-1032f:Old Italic|10330-1034f:Gothic|10350-1037f:Old Permic|10380-1039f:Ugaritic|103a0-103df:Old Persian|10400-1044f:Deseret|10450-1047f:Shavian|10480-104af:Osmanya|104b0-104ff:Osage|10500-1052f:Elbasan|10530-1056f:Caucasian Albanian|10570-105bf:Vithkuqi|10600-1077f:Linear A|10780-107bf:Latin Extended-F|10800-1083f:Cypriot Syllabary|10840-1085f:Imperial Aramaic|10860-1087f:Palmyrene|10880-108af:Nabataean|108e0-108ff:Hatran|10900-1091f:Phoenician|10920-1093f:Lydian|10980-1099f:Meroitic Hieroglyphs|109a0-109ff:Meroitic Cursive|10a00-10a5f:Kharoshthi|10a60-10a7f:Old South Arabian|10a80-10a9f:Old North Arabian|10ac0-10aff:Manichaean|10b00-10b3f:Avestan|10b40-10b5f:Inscriptional Parthian|10b60-10b7f:Inscriptional Pahlavi|10b80-10baf:Psalter Pahlavi|10c00-10c4f:Old Turkic|10c80-10cff:Old Hungarian|10d00-10d3f:Hanifi Rohingya|10e60-10e7f:Rumi Numeral Symbols|10e80-10ebf:Yezidi|10ec0-10eff:Arabic Extended-C|10f00-10f2f:Old Sogdian|10f30-10f6f:Sogdian|10fb0-10fdf:Chorasmian|10fe0-10fff:Elymaic|11000-1107f:Brahmi|11080-110cf:Kaithi|110d0-110ff:Sora Sompeng|11100-1114f:Chakma|11150-1117f:Mahajani|11180-111df:Sharada|111e0-111ff:Sinhala Archaic Numbers|11200-1124f:Khojki|11280-112af:Multani|112b0-112ff:Khudawadi|11300-1137f:Grantha|11400-1147f:Newa|11480-114df:Tirhuta|11580-115ff:Siddham|11600-1165f:Modi|11660-1167f:Mongolian Supplement|11680-116cf:Takri|11700-1173f:Ahom|11800-1184f:Dogra|118a0-118ff:Warang Citi|11900-1195f:Dives Akuru|119a0-119ff:Nandinagari|11a00-11a4f:Zanabazar Square|11a50-11aaf:Soyombo|11ab0-11abf:Unified Canadian Aboriginal Syllabics Extended-A|11ac0-11aff:Pau Cin Hau|11b00-11b5f:Devanagari Extended-A|11c00-11c6f:Bhaiksuki|11c70-11cbf:Marchen|11d00-11d5f:Masaram Gondi|11d60-11daf:Gunjala Gondi|11ee0-11eff:Makasar|11f00-11f5f:Kawi|11fb0-11fbf:Lisu Supplement|11fc0-11fff:Tamil Supplement|12000-123ff:Cuneiform|12400-1247f:Cuneiform Numbers and Punctuation|12480-1254f:Early Dynastic Cuneiform|12f90-12fff:Cypro-Minoan|13000-1342f:Egyptian Hieroglyphs|13430-1343f:Egyptian Hieroglyph Format Controls|14400-1467f:Anatolian Hieroglyphs|16800-16a3f:Bamum Supplement|16a40-16a6f:Mro|16a70-16acf:Tangsa|16ad0-16aff:Bassa Vah|16b00-16b8f:Pahawh Hmong|16e40-16e9f:Medefaidrin|16f00-16f9f:Miao|16fe0-16fff:Ideographic Symbols and Punctuation|17000-187ff:Tangut|18800-18aff:Tangut Components|18b00-18cff:Khitan Small Script|18d00-18d8f:Tangut Supplement|1aff0-1afff:Kana Extended-B|1b000-1b0ff:Kana Supplement|1b100-1b12f:Kana Extended-A|1b130-1b16f:Small Kana Extension|1b170-1b2ff:Nushu|1bc00-1bc9f:Duployan|1bca0-1bcaf:Shorthand Format Controls|1cf00-1cfcf:Znamenny Musical Notation|1d000-1d0ff:Byzantine Musical Symbols|1d100-1d1ff:Musical Symbols|1d200-1d24f:Ancient Greek Musical Notation|1d2c0-1d2df:Kaktovik Numerals|1d2e0-1d2ff:Mayan Numerals|1d300-1d35f:Tai Xuan Jing Symbols|1d360-1d37f:Counting Rod Numerals|1d400-1d7ff:Mathematical Alphanumeric Symbols|1d800-1daaf:Sutton SignWriting|1df00-1dfff:Latin Extended-G|1e000-1e02f:Glagolitic Supplement|1e030-1e08f:Cyrillic Extended-D|1e100-1e14f:Nyiakeng Puachue Hmong|1e290-1e2bf:Toto|1e2c0-1e2ff:Wancho|1e4d0-1e4ff:Nag Mundari|1e7e0-1e7ff:Ethiopic Extended-B|1e800-1e8df:Mende Kikakui|1e900-1e95f:Adlam|1ec70-1ecbf:Indic Siyaq Numbers|1ed00-1ed4f:Ottoman Siyaq Numbers|1ee00-1eeff:Arabic Mathematical Alphabetic Symbols|1f000-1f02f:Mahjong Tiles|1f030-1f09f:Domino Tiles|1f0a0-1f0ff:Playing Cards|1f100-1f1ff:Enclosed Alphanumeric Supplement|1f200-1f2ff:Enclosed Ideographic Supplement|1f300-1f5ff:Miscellaneous Symbols and Pictographs|1f600-1f64f:Emoticons|1f650-1f67f:Ornamental Dingbats|1f680-1f6ff:Transport and Map Symbols|1f700-1f77f:Alchemical Symbols|1f780-1f7ff:Geometric Shapes Extended|1f800-1f8ff:Supplemental Arrows-C|1f900-1f9ff:Supplemental Symbols and Pictographs|1fa00-1fa6f:Chess Symbols|1fa70-1faff:Symbols and Pictographs Extended-A|1fb00-1fbff:Symbols for Legacy Computing|20000-2a6df:CJK Unified Ideographs Extension B|2a700-2b73f:CJK Unified Ideographs Extension C|2b740-2b81f:CJK Unified Ideographs Extension D|2b820-2ceaf:CJK Unified Ideographs Extension E|2ceb0-2ebef:CJK Unified Ideographs Extension F|2ebf0-2ee5f:CJK Unified Ideographs Extension I|2f800-2fa1f:CJK Compatibility Ideographs Supplement|30000-3134f:CJK Unified Ideographs Extension G|31350-323af:CJK Unified Ideographs Extension H|e0000-e007f:Tags|e0100-e01ef:Variation Selectors Supplement|f0000-fffff:Supplementary Private Use Area-A|100000-10ffff:Supplementary Private Use Area-B".split("|").map((b) => { const [r, name] = b.split(":"), [a, z] = r.split("-").map((h) => parseInt(h, 16)); return { a, z, name }; });
export const blockOf = (cp: number) => { let lo = 0, hi = BLOCKS.length - 1; while (lo <= hi) { const m = (lo + hi) >> 1, b = BLOCKS[m]; if (cp < b.a) hi = m - 1; else if (cp > b.z) lo = m + 1; else return b.name; } return "No block"; };
const CATS: [string, string][] = [["Lu", "Uppercase letter"], ["Ll", "Lowercase letter"], ["Lt", "Titlecase letter"], ["Lm", "Modifier letter"], ["Lo", "Other letter"], ["Mn", "Nonspacing mark"], ["Mc", "Spacing mark"], ["Me", "Enclosing mark"], ["Nd", "Decimal digit"], ["Nl", "Letter number"], ["No", "Other number"], ["Pc", "Connector punctuation"], ["Pd", "Dash punctuation"], ["Ps", "Open punctuation"], ["Pe", "Close punctuation"], ["Pi", "Initial quote"], ["Pf", "Final quote"], ["Po", "Other punctuation"], ["Sm", "Math symbol"], ["Sc", "Currency symbol"], ["Sk", "Modifier symbol"], ["So", "Other symbol"], ["Zs", "Space separator"], ["Zl", "Line separator"], ["Zp", "Paragraph separator"], ["Cc", "Control"], ["Cf", "Format"], ["Co", "Private use"], ["Cs", "Surrogate"]];
const CAT_RE = CATS.map(([c, n]) => [new RegExp(`^\\p{${c}}$`, "u"), `${c} (${n})`] as const);
const SCRIPTS = "Latin Greek Cyrillic Armenian Hebrew Arabic Syriac Thaana Devanagari Bengali Gurmukhi Gujarati Oriya Tamil Telugu Kannada Malayalam Sinhala Thai Lao Tibetan Myanmar Georgian Hangul Ethiopic Cherokee Canadian_Aboriginal Ogham Runic Khmer Mongolian Hiragana Katakana Bopomofo Han Yi Shavian Deseret Gothic Braille Coptic Tifinagh Javanese Balinese Common Inherited".split(" ").map((s) => [new RegExp(`^\\p{Script=${s}}$`, "u"), s.replace(/_/g, " ")] as const);
const ENT: Record<number, string> = { 34: "quot", 38: "amp", 39: "apos", 60: "lt", 62: "gt", 160: "nbsp", 169: "copy", 174: "reg", 8211: "ndash", 8212: "mdash", 8216: "lsquo", 8217: "rsquo", 8220: "ldquo", 8221: "rdquo", 8226: "bull", 8230: "hellip", 8364: "euro", 8482: "trade", 215: "times", 247: "divide", 176: "deg", 177: "plusmn", 163: "pound", 165: "yen", 167: "sect", 182: "para", 171: "laquo", 187: "raquo", 233: "eacute", 232: "egrave", 224: "agrave", 231: "ccedil", 252: "uuml", 246: "ouml", 228: "auml", 223: "szlig", 241: "ntilde" };
const U = (cp: number) => `U+${cp.toString(16).toUpperCase().padStart(4, "0")}`;
const hx = (b: ArrayLike<number>, w = 2) => Array.from(b, (x) => x.toString(16).toUpperCase().padStart(w, "0")).join(" ");

/** Code points from text, or from tokens like U+1F600, 0x41, &#233; &#xE9; é when the input is only such tokens. */
const codePoints = (s: string): number[] => {
  const tok = /^(?:\s*(?:U\+|0x|\\u\{?|&#x)([0-9a-f]{1,6})\}?;?|\s*&#(\d{1,7});)+\s*$/i;
  if (tok.test(s)) return [...s.matchAll(/(?:U\+|0x|\\u\{?|&#x)([0-9a-f]{1,6})|&#(\d{1,7})/gi)].map((m) => (m[1] ? parseInt(m[1], 16) : +m[2]));
  return Array.from(s, (c) => c.codePointAt(0)!);
};
const glyphInfo = (cp: number) => {
  if (cp > 0x10ffff) throw new Error(`${U(cp)} is beyond Unicode`);
  const c = String.fromCodePoint(cp), u16 = Array.from({ length: c.length }, (_, k) => c.charCodeAt(k));
  return {
    char: c, codePoint: U(cp), decimal: cp, block: blockOf(cp),
    category: CAT_RE.find(([r]) => r.test(c))?.[1] ?? "Cn (Unassigned)", script: SCRIPTS.find(([r]) => r.test(c))?.[1] ?? "Other",
    utf8: hx(new TextEncoder().encode(c)), utf16: hx(u16, 4),
    html: ENT[cp] ? `&${ENT[cp]};` : `&#x${cp.toString(16).toUpperCase()};`, css: `\\${cp.toString(16).toUpperCase()}`,
    js: cp > 0xffff ? `\\u{${cp.toString(16).toUpperCase()}}` : `\\u${cp.toString(16).toUpperCase().padStart(4, "0")}`,
  };
};

// ---- Shavian. Pronunciations in ARPAbet-like phones (ax = schwa, axr = unstressed er, a = "palm" vowel).
const DICT = new Map(`a ax|about ax b aw t|after ae f t axr|again ax g eh n|all ao l|almost ao l m ow s t|alphabet ae l f ax b eh t|also ao l s ow|always ao l w ey z|am ae m|an ae n|animal ae n ih m ax l|answer ae n s axr|any eh n ih|are aa r|around ax r aw n d|as ae z|ask ae s k|at ae t|away ax w ey|back b ae k|be b iy|because b ih k ao z|been b ih n|before b ih f ao r|began b ih g ae n|being b iy ih ng|below b ih l ow|best b eh s t|better b eh t axr|between b ih t w iy n|big b ih g|body b aa d ih|book b uh k|both b ow th|boy b oy|brown b r aw n|but b ah t|by b ay|call k ao l|came k ey m|can k ae n|can't k a n t|cat k ae t|change ch ey n jh|child ch ay l d|children ch ih l d r ax n|city s ih t ih|close k l ow s|come k ah m|could k uh d|country k ah n t r ih|day d ey|did d ih d|different d ih f r ax n t|do d uw|does d ah z|dog d aa g|done d ah n|don't d ow n t|door d ao r|down d aw n|each iy ch|early er l ih|earth er th|eat iy t|end eh n d|english ih ng g l ih sh|enough ih n ah f|even iy v ax n|ever eh v axr|every eh v r ih|eye ay|face f ey s|family f ae m ax l ih|far f aa r|father f a dh axr|feel f iy l|few f y uw|find f ay n d|first f er s t|follow f aa l ow|food f uw d|form f ao r m|found f aw n d|four f ao r|fox f aa k s|friend f r eh n d|from f r aa m|get g eh t|girl g er l|give g ih v|go g ow|good g uh d|got g aa t|great g r ey t|group g r uw p|had h ae d|half h a f|hand h ae n d|hard h aa r d|has h ae z|have h ae v|he h iy|head h eh d|hear h ih r|heard h er d|hello h ax l ow|help h eh l p|her h er|here h ih r|high h ay|him h ih m|his h ih z|home h ow m|hour aw axr|house h aw s|how h aw|i ay|idea ay d iy ax|if ih f|important ih m p ao r t ax n t|in ih n|into ih n t uw|is ih z|isn't ih z ax n t|it ih t|it's ih t s|its ih t s|just jh ah s t|keep k iy p|kind k ay n d|know n ow|land l ae n d|language l ae ng g w ih jh|large l aa r jh|last l ae s t|later l ey t axr|lazy l ey z ih|learn l er n|leave l iy v|left l eh f t|let l eh t|letter l eh t axr|life l ay f|light l ay t|like l ay k|line l ay n|list l ih s t|little l ih t ax l|live l ih v|long l ao ng|look l uh k|love l ah v|made m ey d|make m ey k|man m ae n|many m eh n ih|may m ey|me m iy|mean m iy n|men m eh n|might m ay t|money m ah n ih|more m ao r|morning m ao r n ih ng|most m ow s t|mother m ah dh axr|move m uw v|much m ah ch|music m y uw z ih k|must m ah s t|my m ay|name n ey m|near n ih r|need n iy d|never n eh v axr|new n y uw|next n eh k s t|night n ay t|no n ow|not n aa t|nothing n ah th ih ng|now n aw|number n ah m b axr|off aa f|often aa f ax n|oh ow|old ow l d|on aa n|once w ah n s|one w ah n|only ow n l ih|open ow p ax n|or ao r|other ah dh axr|our aw axr|out aw t|over ow v axr|own ow n|page p ey jh|paper p ey p axr|part p aa r t|people p iy p ax l|person p er s ax n|picture p ih k ch axr|place p l ey s|play p l ey|please p l iy z|point p oy n t|put p uh t|question k w eh s ch ax n|quick k w ih k|read r iy d|ready r eh d ih|real r iy ax l|really r iy ax l ih|right r ay t|river r ih v axr|room r uw m|said s eh d|same s ey m|saw s ao|say s ey|school s k uw l|sea s iy|second s eh k ax n d|see s iy|seem s iy m|sentence s eh n t ax n s|shavian sh ey v iy ax n|she sh iy|should sh uh d|show sh ow|side s ay d|small s m ao l|so s ow|some s ah m|something s ah m th ih ng|sometimes s ah m t ay m z|son s ah n|song s aa ng|soon s uw n|sound s aw n d|spell s p eh l|start s t aa r t|state s t ey t|still s t ih l|stop s t aa p|story s t ao r ih|study s t ah d ih|such s ah ch|sure sh uh axr|take t ey k|talk t ao k|tell t eh l|than dh ae n|thank th ae ng k|that dh ae t|their dh eh r|them dh eh m|then dh eh n|there dh eh r|these dh iy z|they dh ey|thing th ih ng|think th ih ng k|this dh ih s|those dh ow z|though dh ow|thought th ao t|three th r iy|through th r uw|time t ay m|today t ax d ey|together t ax g eh dh axr|too t uw|took t uh k|tree t r iy|true t r uw|try t r ay|turn t er n|two t uw|under ah n d axr|until ah n t ih l|up ah p|us ah s|use y uw z|very v eh r ih|walk w ao k|want w aa n t|was w aa z|watch w aa ch|water w ao t axr|way w ey|we w iy|well w eh l|went w eh n t|were w er|what w aa t|when w eh n|where w eh r|which w ih ch|while w ay l|white w ay t|who h uw|whole h ow l|why w ay|will w ih l|with w ih dh|without w ih dh aw t|woman w uh m ax n|women w ih m ih n|word w er d|work w er k|world w er l d|would w uh d|write r ay t|writing r ay t ih ng|year y ih r|yes y eh s|you y uw|young y ah ng|your y ao r`.split("|").map((e) => { const k = e.indexOf(" "); return [e.slice(0, k), e.slice(k + 1).split(" ")]; }));
const ABBR: Record<string, string> = { the: "𐑞", of: "𐑝", and: "𐑯", to: "𐑑", for: "𐑓" };
const SH: Record<string, string> = { p: "𐑐", b: "𐑚", t: "𐑑", d: "𐑛", k: "𐑒", g: "𐑜", f: "𐑓", v: "𐑝", th: "𐑔", dh: "𐑞", s: "𐑕", z: "𐑟", sh: "𐑖", zh: "𐑠", ch: "𐑗", jh: "𐑡", y: "𐑘", w: "𐑢", ng: "𐑙", h: "𐑣", l: "𐑤", r: "𐑮", m: "𐑥", n: "𐑯", ih: "𐑦", iy: "𐑰", eh: "𐑧", ey: "𐑱", ae: "𐑨", ay: "𐑲", ax: "𐑩", ah: "𐑳", aa: "𐑪", ow: "𐑴", uh: "𐑫", uw: "𐑵", aw: "𐑬", oy: "𐑶", a: "𐑭", ao: "𐑷", er: "𐑻", axr: "𐑼" };
const VOWEL = new Set(["ih", "iy", "eh", "ey", "ae", "ay", "ax", "ah", "aa", "ow", "uh", "uw", "aw", "oy", "a", "ao", "er", "axr"]);
const RC: Record<string, string> = { aa: "𐑸", a: "𐑸", ao: "𐑹", eh: "𐑺", ih: "𐑽", iy: "𐑽" };

// Letter-to-sound rules: [left context (tested on the letters before), pattern at this point, phones].
const RULES = ([
  ["", "a(?=tions?$)", "ey"], ["", "o(?=tions?$)", "ow"], ["", "u(?=tions?$)", "uw"], ["", "tion", "sh ax n"], ["[aeiou]$", "sion", "zh ax n"], ["", "sion", "sh ax n"],
  ["", "ture", "ch axr"], ["", "cian", "sh ax n"], ["", "[ct]ious", "sh ax s"], ["", "ous$", "ax s"], ["", "ment$", "m ax n t"], ["", "ness$", "n ax s"], ["", "ful$", "f ax l"], ["", "less$", "l ax s"],
  ["[^aeiou]$", "le$", "ax l"], ["..$", "al$", "ax l"], ["..$", "el$", "ax l"], ["..$", "[eo]n$", "ax n"],
  ["^$", "kn", "n"], ["^$", "wr", "r"], ["^$", "gn", "n"], ["", "gn$", "n"], ["", "mb$", "m"], ["^$", "ps", "s"],
  ["", "tch", "ch"], ["", "dge", "jh"], ["", "ch(?=r)", "k"], ["", "ch", "ch"], ["", "sh", "sh"], ["", "ph", "f"], ["", "th", "th"], ["", "wh", "w"], ["", "qu", "k w"], ["", "ck", "k"], ["", "nk", "ng k"], ["", "ng", "ng"],
  ["^$", "gh", "g"], ["", "igh", "ay"], ["", "ough", "ao"], ["", "augh", "ao"], ["", "gh", ""], ["^$", "x", "z"], ["", "x", "k s"],
  ["", "c(?=[eiy])", "s"], ["", "c", "k"], ["", "g(?=[eiy])", "jh"], ["^$", "y(?=[aeiou])", "y"], ["[aeiou]$", "s(?=[aeiouy])", "z"],
  ["", "air", "eh r"], ["", "are$", "eh r"], ["", "ear", "ih r"], ["", "eer", "ih r"], ["", "ere$", "ih r"], ["", "ire$", "ay axr"], ["", "ore$", "ao r"], ["", "our", "aw axr"],
  ["", "ar(?=[aeiouy])", "ae r"], ["", "ar", "aa r"], ["", "or", "ao r"], ["", "er(?=[aeiouy])", "eh r"], [".$", "er$", "axr"], ["", "er", "er"], ["", "ir", "er"], ["", "ur", "er"],
  ["", "alk", "ao k"], ["", "a(?=ll|lt)", "ao"], ["", "a(?=nge)", "ey"], ["", "i(?=nd$|ld$)", "ay"], ["", "o(?=ld|lt)", "ow"],
  ["", "ee", "iy"], ["", "ea", "iy"], ["", "ai|ay", "ey"], ["", "ey$", "ih"], ["", "ei|ey", "ey"], ["", "oa", "ow"], ["", "oo", "uw"], ["", "ou", "aw"], ["", "ow(?=[nld]|er)", "aw"], ["", "ow", "ow"],
  ["", "oi|oy", "oy"], ["", "au|aw", "ao"], ["^.{1,2}$", "ie", "ay"], ["", "ie$", "ih"], ["", "ie", "iy"], ["", "ue$", "uw"], ["", "ew", "uw"],
  ["", "a(?=[^aeiouwxy]e(?:ly|ment|ful|ness)?$)", "ey"], ["", "e(?=[^aeiouwxy]e$)", "iy"], ["", "i(?=[^aeiouwxy]e(?:ly|ment|ful|ness)?$)", "ay"], ["", "o(?=[^aeiouwxy]e(?:ly|ment|ful|ness)?$)", "ow"], ["", "u(?=[^aeiouwxy]e(?:ly|ment|ful|ness)?$)", "uw"], ["", "y(?=[^aeiouwxy]e$)", "ay"],
  ["..$", "e$", ""], ["", "o$", "ow"], ["", "a$", "ax"], ["^[^aeiouy]+$", "y$", "ay"], ["", "y$", "ih"], ["", "i$", "iy"],
  ["", "a", "ae"], ["", "e", "eh"], ["", "i", "ih"], ["", "o", "aa"], ["", "u", "ah"], ["", "y", "ih"], ["", "h", "h"], ["", "j", "jh"], ["", "q", "k"], ["", "[bdfgklmnprstvwz]", "="],
] as const).map(([pre, pat, ph]) => ({ pre: pre ? new RegExp(pre) : null, re: new RegExp(pat, "y"), ph }));

const rules = (w: string): string[] => {
  const out: string[] = [];
  for (let i = 0; i < w.length;) {
    if (/[bdfgklmnprstvz]/.test(w[i]) && w[i + 1] === w[i]) { i++; continue; } // doubled consonant sounds once
    const r = RULES.find((r) => (!r.pre || r.pre.test(w.slice(0, i))) && ((r.re.lastIndex = i), r.re.test(w)));
    if (!r) { i++; continue; }
    const ph = r.ph === "=" ? w[i] : r.ph;
    if (ph) out.push(...ph.split(" "));
    i = r.re.lastIndex;
  }
  return out;
};
const VOICELESS = new Set(["p", "t", "k", "f", "th"]), SIBILANT = new Set(["s", "z", "sh", "zh", "ch", "jh"]);
const phonesOf = (w: string): string[] => {
  const d = DICT.get(w);
  if (d) return d;
  const look = (s: string) => DICT.get(s) ?? DICT.get(s + "e");
  let m: RegExpExecArray | null;
  if (/s$/.test(w) && !/(ss|us|is)$/.test(w) && w.length > 3) {
    const st = phonesOf(w.slice(0, /(?:[sxz]|[cs]h)es$|'s$/.test(w) ? -2 : -1)), last = st[st.length - 1];
    return [...st, ...(SIBILANT.has(last) ? ["ih", "z"] : VOICELESS.has(last) ? ["s"] : ["z"])];
  }
  if ((m = /^(.+?)(ed|ing|er|est|ly)$/.exec(w)) && w.length > 4 && /[aeiouy]/.test(m[1]) && !(m[2] === "ed" && m[1].endsWith("e"))) {
    let st = m[1];
    if (/([bdgmnprt])\1$/.test(st)) st = st.slice(0, -1);
    const base = look(st) ?? (/[^aeiou][aeiou][^aeiouwxy]$/.test(st) && m[2] !== "ly" ? rules(st + "e") : rules(st)), last = base[base.length - 1];
    const suf = m[2] === "ed" ? (last === "t" || last === "d" ? ["ih", "d"] : VOICELESS.has(last) || last === "s" || last === "sh" || last === "ch" ? ["t"] : ["d"]) : m[2] === "ing" ? ["ih", "ng"] : m[2] === "er" ? ["axr"] : m[2] === "est" ? ["ax", "s", "t"] : ["l", "ih"];
    return [...base, ...suf];
  }
  return rules(w);
};
const toShavian = (ph: string[]) => {
  let o = "";
  for (let k = 0; k < ph.length; k++) {
    const p = ph[k], nx = ph[k + 1], after = ph[k + 2];
    if (p === "y" && nx === "uw") { o += "𐑿"; k++; continue; }
    if (p === "iy" && nx === "ax") { o += "𐑾"; k++; continue; }
    if (nx === "r" && RC[p] && (p === "aa" || p === "a" || p === "ao" || !VOWEL.has(after ?? ""))) { o += RC[p]; k++; continue; }
    o += SH[p] ?? "";
  }
  return o;
};
const LATIN: Record<string, string> = { "𐑐": "p", "𐑚": "b", "𐑑": "t", "𐑛": "d", "𐑒": "k", "𐑜": "g", "𐑓": "f", "𐑝": "v", "𐑔": "th", "𐑞": "dh", "𐑕": "s", "𐑟": "z", "𐑖": "sh", "𐑠": "zh", "𐑗": "ch", "𐑡": "j", "𐑘": "y", "𐑢": "w", "𐑙": "ng", "𐑣": "h", "𐑤": "l", "𐑮": "r", "𐑥": "m", "𐑯": "n", "𐑦": "i", "𐑰": "ee", "𐑧": "e", "𐑱": "ay", "𐑨": "a", "𐑲": "eye", "𐑩": "uh", "𐑳": "u", "𐑪": "o", "𐑴": "oh", "𐑫": "oo", "𐑵": "ooh", "𐑬": "ow", "𐑶": "oy", "𐑭": "ah", "𐑷": "aw", "𐑸": "ar", "𐑹": "or", "𐑺": "air", "𐑻": "ur", "𐑼": "er", "𐑽": "eer", "𐑾": "ia", "𐑿": "yoo" };
const UNABBR: Record<string, string> = { "𐑞": "the", "𐑝": "of", "𐑯": "and", "𐑑": "to", "𐑓": "for" };

const STOP = new Set("a an and are as at be but by for from had has have he her his i in is it its of on or she so that the their them they this to was we were what which who will with you your".split(" "));
const graphemes = (s: string): string[] => {
  const Seg = (Intl as unknown as { Segmenter?: new (l?: string, o?: object) => { segment(s: string): Iterable<{ segment: string }> } }).Segmenter;
  if (Seg) return Array.from(new Seg(undefined, { granularity: "grapheme" }).segment(s), (x) => x.segment);
  return Array.from(s.replace(/\r\n/g, "\n").replace(/\p{M}|‍.|[\u{1F3FB}-\u{1F3FF}︎️]/gu, ""));
};
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const tools: Tool[] = [
  T("glyph", "Glyph Inspector", "text", "Every character's code point, Unicode block, category, script, UTF-8/UTF-16 bytes and escapes.",
    [txt("text", "é😀", { hint: "characters, or code points like U+1F600 0x41 &#233;" })],
    (i) => { const cps = codePoints(S(i.text)); if (!cps.length) throw new Error("Type some characters or code points"); if (cps.length > 500) throw new Error("At most 500 characters at a time"); return cps.map(glyphInfo); },
    [[{ text: "A" }, [{ char: "A", codePoint: "U+0041", decimal: 65, block: "Basic Latin", category: "Lu (Uppercase letter)", script: "Latin", utf8: "41", utf16: "0041", html: "&#x41;", css: "\\41", js: "\\u0041" }]],
      [{ text: "U+1F600 &#233;" }, [
        { char: "😀", codePoint: "U+1F600", decimal: 128512, block: "Emoticons", category: "So (Other symbol)", script: "Common", utf8: "F0 9F 98 80", utf16: "D83D DE00", html: "&#x1F600;", css: "\\1F600", js: "\\u{1F600}" },
        { char: "é", codePoint: "U+00E9", decimal: 233, block: "Latin-1 Supplement", category: "Ll (Lowercase letter)", script: "Latin", utf8: "C3 A9", utf16: "00E9", html: "&eacute;", css: "\\E9", js: "\\u00E9" }]],
      [{ text: "́€" }, (o) => { const [a, b] = o as { category: string; script: string; block: string; html: string }[]; return a.category === "Mn (Nonspacing mark)" && a.script === "Inherited" && a.block === "Combining Diacritical Marks" && b.category === "Sc (Currency symbol)" && b.html === "&euro;" && b.block === "Currency Symbols"; }],
      [{ text: "𐑖" }, (o) => (o as { script: string; block: string }[])[0].script === "Shavian" && (o as { block: string }[])[0].block === "Shavian"]]),

  T("shavian", "Shavian Transliterator", "text", "English to the Shavian alphabet (built-in pronunciations plus spelling rules), or Shavian back to a Latin respelling.",
    [long("text", "The quick brown fox jumps over the lazy dog"), ch("direction", ["to shavian", "to latin"]), bool("namerDot", true, { hint: "mark proper names with ·" })],
    (i) => {
      const t = S(i.text);
      if (S(i.direction) === "to latin") {
        return t.replace(/·?[\u{10450}-\u{1047F}]+/gu, (w) => {
          const name = w.startsWith("·"), body = name ? w.slice(1) : w;
          if (!name && UNABBR[body]) return UNABBR[body];
          const s = Array.from(body, (c) => LATIN[c] ?? c).join("");
          return name ? s[0].toUpperCase() + s.slice(1) : s;
        });
      }
      let start = true;
      return t.replace(/[A-Za-z]+(?:['’][A-Za-z]+)?|[.!?]+/g, (w) => {
        if (/^[.!?]/.test(w)) { start = true; return w; }
        const lw = w.toLowerCase().replace(/’/g, "'"), proper = i.namerDot !== false && !start && /^[A-Z][a-z]/.test(w) && lw !== "i";
        start = false;
        return ABBR[lw] && !proper ? ABBR[lw] : (proper ? "·" : "") + toShavian(phonesOf(lw));
      });
    },
    [[{ text: "The quick brown fox jumps over the lazy dog." }, "𐑞 𐑒𐑢𐑦𐑒 𐑚𐑮𐑬𐑯 𐑓𐑪𐑒𐑕 𐑡𐑳𐑥𐑐𐑕 𐑴𐑝𐑼 𐑞 𐑤𐑱𐑟𐑦 𐑛𐑪𐑜."],
      [{ text: "music, idea and you are here; read Shavian" }, "𐑥𐑿𐑟𐑦𐑒, 𐑲𐑛𐑾 𐑯 𐑿 𐑸 𐑣𐑽; 𐑮𐑰𐑛 ·𐑖𐑱𐑝𐑾𐑯"],
      [{ text: "plate sheep rain nation farmer kicked dogs jumping liked" }, "𐑐𐑤𐑱𐑑 𐑖𐑰𐑐 𐑮𐑱𐑯 𐑯𐑱𐑖𐑩𐑯 𐑓𐑸𐑥𐑼 𐑒𐑦𐑒𐑑 𐑛𐑪𐑜𐑟 𐑡𐑳𐑥𐑐𐑦𐑙 𐑤𐑲𐑒𐑑"],
      [{ text: "𐑞 𐑒𐑨𐑑 𐑯 ·𐑡𐑪𐑯", direction: ["to latin"] }, "the kat and Jon"]]),

  T("wc", "Word Counter", "text", "Words, characters, sentences, paragraphs, reading and speaking time, and the most used words.",
    [long("text")],
    (i) => {
      const t = S(i.text), cjk = (t.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu) ?? []).length;
      const words = t.replace(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu, " ").match(/[\p{L}\p{N}]+(?:['’.\-][\p{L}\p{N}]+)*/gu) ?? [];
      const n = words.length + cjk, g = graphemes(t), freq = new Map<string, number>();
      for (const w of words) { const k = w.toLowerCase(); if (!STOP.has(k)) freq.set(k, (freq.get(k) ?? 0) + 1); }
      const letters = words.reduce((a, w) => a + (w.match(/[\p{L}\p{N}]/gu) ?? []).length, 0);
      return {
        words: n, characters: g.length, charactersNoSpaces: g.filter((c) => !/^\s+$/.test(c)).length,
        sentences: (t.match(/[^.!?…。！？]*[\p{L}\p{N}][^.!?…。！？]*(?:[.!?…。！？]+|$)/gu) ?? []).length,
        paragraphs: t.split(/\n\s*\n/).filter((p) => /\S/.test(p)).length, lines: t ? t.split(/\r\n|\r|\n/).length : 0,
        readingSeconds: Math.round((n / 238) * 60), speakingSeconds: Math.round((n / 150) * 60),
        avgWordLength: words.length ? Math.round((letters / words.length) * 10) / 10 : 0,
        longestWord: words.reduce((a, w) => (w.length > a.length ? w : a), ""),
        topWords: [...freq].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([word, count]) => ({ word, count })),
      };
    },
    [[{ text: "Hello world. This is a test!\n\nSecond paragraph here." }, { words: 9, characters: 52, charactersNoSpaces: 43, sentences: 3, paragraphs: 2, lines: 3, readingSeconds: 2, speakingSeconds: 4, avgWordLength: 4.4, longestWord: "paragraph", topWords: [{ word: "hello", count: 1 }, { word: "world", count: 1 }, { word: "test", count: 1 }, { word: "second", count: 1 }, { word: "paragraph", count: 1 }] }],
      [{ text: "👍🏽 café́ don't, don't 日本語" }, (o) => { const x = o as { words: number; characters: number; topWords: { word: string; count: number }[] }; return x.words === 6 && x.characters === 23 && x.topWords[0].word === "don't" && x.topWords[0].count === 2; }],
      [{ text: "" }, { words: 0, characters: 0, charactersNoSpaces: 0, sentences: 0, paragraphs: 0, lines: 0, readingSeconds: 0, speakingSeconds: 0, avgWordLength: 0, longestWord: "", topWords: [] }]]),

  T("meta", "Meta Tag Generator", "dev", "HTML <head> meta tags for SEO, Open Graph and Twitter/X cards.",
    [txt("title", "My Page"), long("description", "A short description of the page."), txt("url", ""), txt("image", "", { hint: "absolute URL of a 1200×630 image" }), txt("siteName", ""), txt("twitter", "", { hint: "@handle" }),
      ch("type", ["website", "article", "product", "profile"]), txt("author", ""), txt("keywords", ""), txt("themeColor", ""), txt("locale", "en_US"), bool("noindex")],
    (i) => {
      const v = (k: string) => S(i[k]).trim(), title = v("title"), desc = v("description"), url = v("url"), img = v("image");
      if (!title) throw new Error("A title is required");
      const m = (attr: string, k: string, val: string) => (val ? [`<meta ${attr}="${k}" content="${esc(val)}">`] : []);
      return [
        '<meta charset="utf-8">', '<meta name="viewport" content="width=device-width, initial-scale=1">', `<title>${esc(title)}</title>`,
        ...m("name", "description", desc), ...m("name", "author", v("author")), ...m("name", "keywords", v("keywords")), ...m("name", "theme-color", v("themeColor")),
        ...(i.noindex ? ['<meta name="robots" content="noindex, nofollow">'] : []), ...(url ? [`<link rel="canonical" href="${esc(url)}">`] : []),
        ...m("property", "og:type", S(i.type, "website")), ...m("property", "og:title", title), ...m("property", "og:description", desc), ...m("property", "og:url", url),
        ...m("property", "og:image", img), ...m("property", "og:site_name", v("siteName")), ...m("property", "og:locale", v("locale")),
        ...m("name", "twitter:card", img ? "summary_large_image" : "summary"), ...m("name", "twitter:title", title), ...m("name", "twitter:description", desc), ...m("name", "twitter:image", img), ...m("name", "twitter:site", v("twitter")),
      ].join("\n");
    },
    [[{ title: "Tom & Jerry", description: 'Cat "vs" mouse', url: "https://example.com/tj", image: "https://example.com/tj.png", twitter: "@ex", locale: "" },
      '<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>Tom &amp; Jerry</title>\n<meta name="description" content="Cat &quot;vs&quot; mouse">\n<link rel="canonical" href="https://example.com/tj">\n<meta property="og:type" content="website">\n<meta property="og:title" content="Tom &amp; Jerry">\n<meta property="og:description" content="Cat &quot;vs&quot; mouse">\n<meta property="og:url" content="https://example.com/tj">\n<meta property="og:image" content="https://example.com/tj.png">\n<meta name="twitter:card" content="summary_large_image">\n<meta name="twitter:title" content="Tom &amp; Jerry">\n<meta name="twitter:description" content="Cat &quot;vs&quot; mouse">\n<meta name="twitter:image" content="https://example.com/tj.png">\n<meta name="twitter:site" content="@ex">'],
      [{ title: "Hi", description: "", noindex: true, locale: "" }, '<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>Hi</title>\n<meta name="robots" content="noindex, nofollow">\n<meta property="og:type" content="website">\n<meta property="og:title" content="Hi">\n<meta name="twitter:card" content="summary">\n<meta name="twitter:title" content="Hi">']]),
];
