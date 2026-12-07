import { sha256 } from "@noble/hashes/sha2.js";
import { b64, file, hex, lines, str, unb64, utf8, type Tool } from "./kit";
import { latin1, mk, rand } from "./chef-g-p-lib";

// Text, web and developer helpers: casing, git, HTML, JWT, keyboard codes, MIME, Morse, colours, dates, permissions, phones…

const words = (s: string) => String(s ?? "").replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").split(/[^A-Za-z0-9]+/).filter(Boolean);
const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();

// ---------- HTML entities (HTML 4 set + numeric) ----------
const LATIN1 = "nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml".split(" ");
const GREEK = "Alpha Beta Gamma Delta Epsilon Zeta Eta Theta Iota Kappa Lambda Mu Nu Xi Omicron Pi Rho _ Sigma Tau Upsilon Phi Chi Psi Omega".split(" ");
const OTHER: Record<string, number> = { quot: 34, amp: 38, apos: 39, lt: 60, gt: 62, OElig: 338, oelig: 339, Scaron: 352, scaron: 353, Yuml: 376, fnof: 402, circ: 710, tilde: 732, thetasym: 977, upsih: 978, piv: 982, ensp: 8194, emsp: 8195, thinsp: 8201, zwnj: 8204, zwj: 8205, lrm: 8206, rlm: 8207, ndash: 8211, mdash: 8212, lsquo: 8216, rsquo: 8217, sbquo: 8218, ldquo: 8220, rdquo: 8221, bdquo: 8222, dagger: 8224, Dagger: 8225, bull: 8226, hellip: 8230, permil: 8240, prime: 8242, Prime: 8243, lsaquo: 8249, rsaquo: 8250, oline: 8254, frasl: 8260, euro: 8364, image: 8465, weierp: 8472, real: 8476, trade: 8482, alefsym: 8501, larr: 8592, uarr: 8593, rarr: 8594, darr: 8595, harr: 8596, crarr: 8629, lArr: 8656, uArr: 8657, rArr: 8658, dArr: 8659, hArr: 8660, forall: 8704, part: 8706, exist: 8707, empty: 8709, nabla: 8711, isin: 8712, notin: 8713, ni: 8715, prod: 8719, sum: 8721, minus: 8722, lowast: 8727, radic: 8730, prop: 8733, infin: 8734, ang: 8736, and: 8743, or: 8744, cap: 8745, cup: 8746, int: 8747, there4: 8756, sim: 8764, cong: 8773, asymp: 8776, ne: 8800, equiv: 8801, le: 8804, ge: 8805, sub: 8834, sup: 8835, nsub: 8836, sube: 8838, supe: 8839, oplus: 8853, otimes: 8855, perp: 8869, sdot: 8901, lceil: 8968, rceil: 8969, lfloor: 8970, rfloor: 8971, lang: 9001, rang: 9002, loz: 9674, spades: 9824, clubs: 9827, hearts: 9829, diams: 9830 };
export const ENTITIES: Record<string, number> = { ...OTHER, ...Object.fromEntries(LATIN1.map((n, i) => [n, 160 + i])), ...Object.fromEntries(GREEK.flatMap((n, i) => (n === "_" ? [] : [[n, 913 + i], [n.toLowerCase(), 945 + i]]))), sigmaf: 962 };
const BY_CODE = new Map(Object.entries(ENTITIES).filter(([n]) => n !== "apos").map(([n, c]) => [c, n]));
export const htmlDecode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, e: string) => {
  const c = e[0] === "#" ? parseInt(e[1] === "x" || e[1] === "X" ? e.slice(2) : e.slice(1), e[1] === "x" || e[1] === "X" ? 16 : 10) : ENTITIES[e];
  return c !== undefined && c <= 0x10ffff ? String.fromCodePoint(c) : m;
});
const htmlEscape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

// ---------- Small markup → HTML ----------
function markup(src: string) {
  const inline = (s: string) => htmlEscape(s).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/__(.+?)__/g, "<u>$1</u>").replace(/\*(.+?)\*/g, "<em>$1</em>").replace(/~~(.+?)~~/g, "<s>$1</s>").replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>');
  const out: string[] = []; let list: string | null = null, para: string[] = [], code: string[] | null = null;
  const flush = () => { if (para.length) out.push(`<p>${para.map(inline).join("<br>")}</p>`); para = []; if (list) out.push(`</${list}>`); list = null; };
  for (const l of lines(src)) {
    if (code) { if (/^```/.test(l)) { out.push(`<pre><code>${htmlEscape(code.join("\n"))}</code></pre>`); code = null; } else code.push(l); continue; }
    if (/^```/.test(l)) { flush(); code = []; continue; }
    const h = l.match(/^(#{1,6})\s+(.*)$/), li = l.match(/^\s*([-*]|\d+\.)\s+(.*)$/), q = l.match(/^>\s?(.*)$/);
    if (h) { flush(); out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`); }
    else if (li) { const t = /\d/.test(li[1]) ? "ol" : "ul"; if (para.length || (list && list !== t)) flush(); if (!list) out.push(`<${(list = t)}>`); out.push(`<li>${inline(li[2])}</li>`); }
    else if (q) { flush(); out.push(`<blockquote>${inline(q[1])}</blockquote>`); }
    else if (/^\s*(---|\*\*\*)\s*$/.test(l)) { flush(); out.push("<hr>"); }
    else if (!l.trim()) flush();
    else { if (list) flush(); para.push(l.trim()); }
  }
  if (code) out.push(`<pre><code>${htmlEscape(code.join("\n"))}</code></pre>`);
  flush();
  return out.join("\n");
}

// ---------- Reference data ----------
const GIT: [string, string, string][] = [
  ["Setup", "git config --global user.name \"Name\"", "Set your name for commits"], ["Setup", "git config --global user.email you@example.com", "Set your email for commits"], ["Setup", "git init", "Create a repository in this folder"], ["Setup", "git clone <url>", "Copy a remote repository"],
  ["Basics", "git status", "What changed and what is staged"], ["Basics", "git add <file>", "Stage a file (git add -A for everything)"], ["Basics", "git commit -m \"message\"", "Commit staged changes"], ["Basics", "git commit --amend", "Edit the last commit (message or content)"], ["Basics", "git diff", "Unstaged changes (--staged for staged)"], ["Basics", "git rm <file>", "Delete a file and stage the removal"], ["Basics", "git mv <old> <new>", "Rename a file"],
  ["Branches", "git branch", "List branches"], ["Branches", "git switch -c <branch>", "Create and switch to a branch"], ["Branches", "git switch <branch>", "Switch branches"], ["Branches", "git merge <branch>", "Merge a branch into the current one"], ["Branches", "git rebase <branch>", "Replay your commits on top of another branch"], ["Branches", "git branch -d <branch>", "Delete a merged branch"], ["Branches", "git cherry-pick <commit>", "Apply one commit here"],
  ["Remote", "git remote -v", "List remotes"], ["Remote", "git fetch", "Download remote changes without merging"], ["Remote", "git pull", "Fetch and merge (--rebase to rebase)"], ["Remote", "git push -u origin <branch>", "Push and track a branch"], ["Remote", "git push --force-with-lease", "Force-push safely after a rebase"],
  ["Undo", "git restore <file>", "Discard unstaged changes to a file"], ["Undo", "git restore --staged <file>", "Unstage a file"], ["Undo", "git reset --soft HEAD~1", "Undo the last commit, keep changes staged"], ["Undo", "git reset --hard HEAD", "Throw away all local changes (destructive)"], ["Undo", "git revert <commit>", "New commit that undoes a commit"], ["Undo", "git reflog", "Find lost commits"],
  ["Stash", "git stash", "Shelve uncommitted changes"], ["Stash", "git stash pop", "Re-apply the last stash"], ["Stash", "git stash list", "List stashes"],
  ["History", "git log --oneline --graph", "Compact history graph"], ["History", "git show <commit>", "Show a commit"], ["History", "git blame <file>", "Who changed each line"], ["History", "git bisect start", "Binary-search for the commit that broke something"],
  ["Tags", "git tag v1.0.0", "Tag the current commit"], ["Tags", "git push --tags", "Push tags"],
];
const GITIGNORE: Record<string, string[]> = {
  Node: ["node_modules/", "npm-debug.log*", "yarn-debug.log*", "yarn-error.log*", "pnpm-debug.log*", ".npm/", "dist/", "build/", "coverage/", ".env", ".env.*.local"],
  Python: ["__pycache__/", "*.py[cod]", "*.egg-info/", ".venv/", "venv/", "env/", ".pytest_cache/", ".mypy_cache/", ".ruff_cache/", "dist/", "build/", ".coverage", "htmlcov/", ".ipynb_checkpoints/"],
  Java: ["*.class", "*.jar", "*.war", "target/", ".gradle/", "build/", "hs_err_pid*"],
  Go: ["*.exe", "*.test", "*.out", "vendor/", "go.work"], Rust: ["target/", "**/*.rs.bk"],
  Ruby: ["*.gem", ".bundle/", "vendor/bundle/", "log/", "tmp/", "coverage/"], PHP: ["vendor/", "composer.phar", ".phpunit.result.cache"],
  DotNet: ["bin/", "obj/", "*.user", "*.suo", ".vs/", "TestResults/"], Swift: ["build/", "DerivedData/", "*.xcuserstate", "xcuserdata/", ".build/", "Pods/"],
  Android: ["*.apk", "*.aab", ".gradle/", "local.properties", "build/", "captures/", ".externalNativeBuild/", ".cxx/"], Expo: [".expo/", "dist/", "web-build/", "ios/", "android/", "*.jks", "*.p8", "*.p12", "*.mobileprovision"],
  Unity: ["Library/", "Temp/", "Obj/", "Build/", "Builds/", "Logs/", "UserSettings/", "*.csproj", "*.sln"], Terraform: [".terraform/", "*.tfstate", "*.tfstate.*", "crash.log", "*.tfvars", ".terraform.lock.hcl"],
  macOS: [".DS_Store", ".AppleDouble", ".LSOverride", "._*", ".Spotlight-V100", ".Trashes"], Windows: ["Thumbs.db", "ehthumbs.db", "Desktop.ini", "$RECYCLE.BIN/", "*.lnk"], Linux: ["*~", ".directory", ".Trash-*", ".nfs*"],
  VSCode: [".vscode/*", "!.vscode/settings.json", "!.vscode/extensions.json", "*.code-workspace"], JetBrains: [".idea/", "*.iml", "out/"], Dotenv: [".env", ".env.local", ".env.*.local"],
};
const KEYS: [string, string, number][] = [
  ...Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ", (c) => [c.toLowerCase(), `Key${c}`, c.charCodeAt(0)] as [string, string, number]),
  ...Array.from("0123456789", (c) => [c, `Digit${c}`, c.charCodeAt(0)] as [string, string, number]),
  ...Array.from({ length: 12 }, (_, i) => [`F${i + 1}`, `F${i + 1}`, 112 + i] as [string, string, number]),
  ["Enter", "Enter", 13], ["Escape", "Escape", 27], ["Backspace", "Backspace", 8], ["Tab", "Tab", 9], [" ", "Space", 32], ["Shift", "ShiftLeft", 16], ["Control", "ControlLeft", 17], ["Alt", "AltLeft", 18], ["Meta", "MetaLeft", 91], ["CapsLock", "CapsLock", 20],
  ["ArrowLeft", "ArrowLeft", 37], ["ArrowUp", "ArrowUp", 38], ["ArrowRight", "ArrowRight", 39], ["ArrowDown", "ArrowDown", 40], ["Insert", "Insert", 45], ["Delete", "Delete", 46], ["Home", "Home", 36], ["End", "End", 35], ["PageUp", "PageUp", 33], ["PageDown", "PageDown", 34],
  [";", "Semicolon", 186], ["=", "Equal", 187], [",", "Comma", 188], ["-", "Minus", 189], [".", "Period", 190], ["/", "Slash", 191], ["`", "Backquote", 192], ["[", "BracketLeft", 219], ["\\", "Backslash", 220], ["]", "BracketRight", 221], ["'", "Quote", 222],
];
const SHIFTED: Record<string, string> = { "!": "1", "@": "2", "#": "3", $: "4", "%": "5", "^": "6", "&": "7", "*": "8", "(": "9", ")": "0", ":": ";", "+": "=", "<": ",", _: "-", ">": ".", "?": "/", "~": "`", "{": "[", "|": "\\", "}": "]", '"': "'" };
function keyInfo(k: string) {
  if (/^\d{1,3}$/.test(k) && k.length > 1) { const e = KEYS.find(([, , c]) => c === +k); if (!e) throw new Error(`No key with keyCode ${k}`); k = e[0]; }
  const base = SHIFTED[k] ?? (k.length === 1 ? k.toLowerCase() : k), shift = !!SHIFTED[k] || (k.length === 1 && k !== k.toLowerCase());
  const e = KEYS.find(([n]) => n.toLowerCase() === base.toLowerCase());
  if (!e) throw new Error(`Unknown key "${k}"`);
  return { key: k, code: e[1], keyCode: e[2], which: e[2], location: /Left$/.test(e[1]) ? "1 (left)" : "0 (standard)", shift };
}
const MIME: Record<string, string> = {
  html: "text/html", htm: "text/html", css: "text/css", js: "text/javascript", mjs: "text/javascript", json: "application/json", jsonld: "application/ld+json", xml: "application/xml", txt: "text/plain", csv: "text/csv", tsv: "text/tab-separated-values", md: "text/markdown", ics: "text/calendar", vcf: "text/vcard", yaml: "application/yaml", yml: "application/yaml", toml: "application/toml",
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", heic: "image/heic", svg: "image/svg+xml", ico: "image/vnd.microsoft.icon", bmp: "image/bmp", tif: "image/tiff", tiff: "image/tiff",
  mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", oga: "audio/ogg", flac: "audio/flac", m4a: "audio/mp4", aac: "audio/aac", opus: "audio/opus", mid: "audio/midi", midi: "audio/midi", weba: "audio/webm",
  mp4: "video/mp4", m4v: "video/mp4", webm: "video/webm", ogv: "video/ogg", mov: "video/quicktime", avi: "video/x-msvideo", mkv: "video/x-matroska", mpeg: "video/mpeg", "3gp": "video/3gpp", ts: "video/mp2t",
  pdf: "application/pdf", zip: "application/zip", gz: "application/gzip", tar: "application/x-tar", "7z": "application/x-7z-compressed", rar: "application/vnd.rar", bz2: "application/x-bzip2", xz: "application/x-xz", zst: "application/zstd",
  doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ppt: "application/vnd.ms-powerpoint", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation", odt: "application/vnd.oasis.opendocument.text", ods: "application/vnd.oasis.opendocument.spreadsheet", rtf: "application/rtf", epub: "application/epub+zip",
  woff: "font/woff", woff2: "font/woff2", ttf: "font/ttf", otf: "font/otf", wasm: "application/wasm", bin: "application/octet-stream", exe: "application/vnd.microsoft.portable-executable", apk: "application/vnd.android.package-archive", dmg: "application/x-apple-diskimage", jar: "application/java-archive", sh: "application/x-sh", php: "application/x-httpd-php", sql: "application/sql", gpx: "application/gpx+xml", kml: "application/vnd.google-earth.kml+xml", webmanifest: "application/manifest+json",
};
const MORSE: Record<string, string> = { A: ".-", B: "-...", C: "-.-.", D: "-..", E: ".", F: "..-.", G: "--.", H: "....", I: "..", J: ".---", K: "-.-", L: ".-..", M: "--", N: "-.", O: "---", P: ".--.", Q: "--.-", R: ".-.", S: "...", T: "-", U: "..-", V: "...-", W: ".--", X: "-..-", Y: "-.--", Z: "--..", 0: "-----", 1: ".----", 2: "..---", 3: "...--", 4: "....-", 5: ".....", 6: "-....", 7: "--...", 8: "---..", 9: "----.", ".": ".-.-.-", ",": "--..--", "?": "..--..", "'": ".----.", "!": "-.-.--", "/": "-..-.", "(": "-.--.", ")": "-.--.-", "&": ".-...", ":": "---...", ";": "-.-.-.", "=": "-...-", "+": ".-.-.", "-": "-....-", _: "..--.-", '"': ".-..-.", $: "...-..-", "@": ".--.-." };
const UNMORSE = Object.fromEntries(Object.entries(MORSE).map(([k, v]) => [v, k]));
const NAMED: Record<string, string> = { black: "000000", silver: "c0c0c0", gray: "808080", grey: "808080", white: "ffffff", maroon: "800000", red: "ff0000", purple: "800080", fuchsia: "ff00ff", magenta: "ff00ff", green: "008000", lime: "00ff00", olive: "808000", yellow: "ffff00", navy: "000080", blue: "0000ff", teal: "008080", aqua: "00ffff", cyan: "00ffff", orange: "ffa500", rebeccapurple: "663399", transparent: "00000000" };
const CALLING: Record<string, string> = { 1: "US CA PR + NANP", 7: "RU KZ", 20: "EG", 27: "ZA", 30: "GR", 31: "NL", 32: "BE", 33: "FR", 34: "ES", 36: "HU", 39: "IT", 40: "RO", 41: "CH", 43: "AT", 44: "GB", 45: "DK", 46: "SE", 47: "NO", 48: "PL", 49: "DE", 51: "PE", 52: "MX", 53: "CU", 54: "AR", 55: "BR", 56: "CL", 57: "CO", 58: "VE", 60: "MY", 61: "AU", 62: "ID", 63: "PH", 64: "NZ", 65: "SG", 66: "TH", 81: "JP", 82: "KR", 84: "VN", 86: "CN", 90: "TR", 91: "IN", 92: "PK", 93: "AF", 94: "LK", 95: "MM", 98: "IR", 211: "SS", 212: "MA", 213: "DZ", 216: "TN", 218: "LY", 220: "GM", 221: "SN", 222: "MR", 223: "ML", 224: "GN", 225: "CI", 226: "BF", 227: "NE", 228: "TG", 229: "BJ", 230: "MU", 231: "LR", 232: "SL", 233: "GH", 234: "NG", 235: "TD", 236: "CF", 237: "CM", 238: "CV", 239: "ST", 240: "GQ", 241: "GA", 242: "CG", 243: "CD", 244: "AO", 245: "GW", 248: "SC", 249: "SD", 250: "RW", 251: "ET", 252: "SO", 253: "DJ", 254: "KE", 255: "TZ", 256: "UG", 257: "BI", 258: "MZ", 260: "ZM", 261: "MG", 262: "RE YT", 263: "ZW", 264: "NA", 265: "MW", 266: "LS", 267: "BW", 268: "SZ", 269: "KM", 290: "SH", 291: "ER", 297: "AW", 298: "FO", 299: "GL", 350: "GI", 351: "PT", 352: "LU", 353: "IE", 354: "IS", 355: "AL", 356: "MT", 357: "CY", 358: "FI", 359: "BG", 370: "LT", 371: "LV", 372: "EE", 373: "MD", 374: "AM", 375: "BY", 376: "AD", 377: "MC", 378: "SM", 380: "UA", 381: "RS", 382: "ME", 383: "XK", 385: "HR", 386: "SI", 387: "BA", 389: "MK", 420: "CZ", 421: "SK", 423: "LI", 500: "FK", 501: "BZ", 502: "GT", 503: "SV", 504: "HN", 505: "NI", 506: "CR", 507: "PA", 508: "PM", 509: "HT", 590: "GP", 591: "BO", 592: "GY", 593: "EC", 594: "GF", 595: "PY", 596: "MQ", 597: "SR", 598: "UY", 599: "CW", 670: "TL", 672: "NF", 673: "BN", 674: "NR", 675: "PG", 676: "TO", 677: "SB", 678: "VU", 679: "FJ", 680: "PW", 681: "WF", 682: "CK", 683: "NU", 685: "WS", 686: "KI", 687: "NC", 688: "TV", 689: "PF", 690: "TK", 691: "FM", 692: "MH", 850: "KP", 852: "HK", 853: "MO", 855: "KH", 856: "LA", 880: "BD", 886: "TW", 960: "MV", 961: "LB", 962: "JO", 963: "SY", 964: "IQ", 965: "KW", 966: "SA", 967: "YE", 968: "OM", 970: "PS", 971: "AE", 972: "IL", 973: "BH", 974: "QA", 975: "BT", 976: "MN", 977: "NP", 992: "TJ", 993: "TM", 994: "AZ", 995: "GE", 996: "KG", 998: "UZ" };
const CODE_OF = Object.fromEntries(Object.entries(CALLING).flatMap(([c, iso]) => iso.split(" ").filter((x) => /^[A-Z]{2}$/.test(x)).map((x) => [x, c])));
const TRUNK0 = new Set("GB DE FR NL BE AT CH SE FI IE IN AU NZ JP KR CN ZA NG KE TR PK ID MY PH TH VN EG IL UA".split(" "));

// ---------- Dates ----------
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const ord = (n: number) => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th");
const pad2 = (n: number) => String(n).padStart(2, "0");
const offsetMin = (tz: string) => { if (/^(UTC|GMT|Z)$/i.test(tz.trim())) return 0; const m = tz.trim().match(/^(?:UTC|GMT)?\s*([+-])(\d{1,2}):?(\d{2})?$/i); if (!m) throw new Error(`Timezone must be UTC or an offset like +05:30`); return (m[1] === "-" ? -1 : 1) * (+m[2] * 60 + +(m[3] ?? 0)); };
function parseWithFormat(s: string, fmt: string, tzMin: number): number {
  if (fmt === "Auto") { const t = Date.parse(s.trim()); if (isNaN(t)) throw new Error("Could not read that date; give an input format"); return /([zZ]|[+-]\d\d:?\d\d)$/.test(s.trim()) || /GMT|UTC/.test(s) ? t : t - (tzMin - -new Date(t).getTimezoneOffset()) * 60000; }
  if (fmt === "X") return Number(s) * 1000;
  if (fmt === "x") return Number(s);
  const tokens = fmt.match(/YYYY|YY|MMMM|MMM|MM|M|Do|DD|D|HH|H|hh|h|mm|m|ss|s|SSS|A|a|ZZ|Z|\[[^\]]*\]|./g) ?? [];
  let re = "^\\s*"; const order: string[] = [];
  for (const t of tokens) {
    const g: Record<string, string> = { YYYY: "(\\d{4})", YY: "(\\d{2})", MMMM: `(${MONTHS.join("|")})`, MMM: `(${MONTHS.map((m) => m.slice(0, 3)).join("|")})`, MM: "(\\d{2})", M: "(\\d{1,2})", Do: "(\\d{1,2})(?:st|nd|rd|th)", DD: "(\\d{2})", D: "(\\d{1,2})", HH: "(\\d{2})", H: "(\\d{1,2})", hh: "(\\d{2})", h: "(\\d{1,2})", mm: "(\\d{2})", m: "(\\d{1,2})", ss: "(\\d{2})", s: "(\\d{1,2})", SSS: "(\\d{3})", A: "(AM|PM)", a: "(am|pm)", ZZ: "([+-]\\d{2}\\d{2}|Z)", Z: "([+-]\\d{2}:\\d{2}|Z)" };
    if (g[t]) { re += g[t]; order.push(t); } else re += t.startsWith("[") ? t.slice(1, -1).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  const m = s.match(new RegExp(re + "\\s*$", "i"));
  if (!m) throw new Error(`"${s}" does not match the format ${fmt}`);
  let y = 1970, mo = 0, d = 1, h = 0, mi = 0, se = 0, ms = 0, pm: boolean | undefined, off = tzMin;
  order.forEach((t, k) => {
    const v = m[k + 1];
    if (t === "YYYY") y = +v; else if (t === "YY") y = 2000 + +v - (+v >= 69 ? 100 : 0);
    else if (t === "MMMM" || t === "MMM") mo = MONTHS.findIndex((x) => x.toLowerCase().startsWith(v.toLowerCase().slice(0, 3)));
    else if (t === "MM" || t === "M") mo = +v - 1; else if (t === "DD" || t === "D" || t === "Do") d = +v;
    else if (t[0] === "H" || t[0] === "h") h = +v; else if (t[0] === "m") mi = +v; else if (t === "ss" || t === "s") se = +v; else if (t === "SSS") ms = +v;
    else if (t === "A" || t === "a") pm = v.toLowerCase() === "pm"; else off = v === "Z" ? 0 : offsetMin(v);
  });
  if (pm !== undefined) h = (h % 12) + (pm ? 12 : 0);
  return Date.UTC(y, mo, d, h, mi, se, ms) - off * 60000;
}
function dateInfo(t: number, tzMin: number, tzLabel: string) {
  const d = new Date(t + tzMin * 60000), y = d.getUTCFullYear(), mo = d.getUTCMonth(), day = d.getUTCDate(), h = d.getUTCHours();
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0, doy = Math.floor((Date.UTC(y, mo, day) - Date.UTC(y, 0, 1)) / 86400000) + 1;
  const th = new Date(Date.UTC(y, mo, day + 3 - ((d.getUTCDay() + 6) % 7))), week = 1 + Math.floor((th.getTime() - Date.UTC(th.getUTCFullYear(), 0, 4)) / 604800000 + ((new Date(Date.UTC(th.getUTCFullYear(), 0, 4)).getUTCDay() + 6) % 7) / 7);
  const off = `${tzMin < 0 ? "-" : "+"}${pad2(Math.floor(Math.abs(tzMin) / 60))}${pad2(Math.abs(tzMin) % 60)}`;
  return [`Date: ${DAYS[d.getUTCDay()]} ${ord(day)} ${MONTHS[mo]} ${y}`, `Time: ${pad2(h)}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`, `Period: ${h < 12 ? "AM" : "PM"}`, `Timezone: ${tzLabel}`, `UTC offset: ${off}`, `Leap year: ${leap}`, `Days in this month: ${new Date(Date.UTC(y, mo + 1, 0)).getUTCDate()}`, `Day of year: ${doy}`, `ISO week number: ${week}`, `Quarter: ${Math.floor(mo / 3) + 1}`, `Unix time: ${Math.floor(t / 1000)}`, `ISO 8601: ${new Date(t).toISOString()}`].join("\n");
}

// ---------- Colours ----------
function parseColour(s: string): [number, number, number, number] {
  const t = s.trim().toLowerCase();
  const hx = NAMED[t] ?? t.match(/^#?([0-9a-f]{3,8})$/)?.[1];
  if (hx && [3, 4, 6, 8].includes(hx.length)) { const f = hx.length <= 4 ? Array.from(hx, (c) => c + c).join("") : hx; return [parseInt(f.slice(0, 2), 16), parseInt(f.slice(2, 4), 16), parseInt(f.slice(4, 6), 16), f.length === 8 ? parseInt(f.slice(6), 16) / 255 : 1]; }
  const fn = t.match(/^(rgba?|hsla?|hsv|cmyk)\(([^)]*)\)$/);
  if (!fn) throw new Error(`Unrecognised colour: ${s}`);
  const n = fn[2].split(/[\s,/]+/).filter(Boolean).map((v) => (v.endsWith("%") ? parseFloat(v) / 100 : parseFloat(v)));
  if (fn[1].startsWith("rgb")) return [0, 1, 2].map((k) => Math.round(fn[2].split(/[\s,/]+/).filter(Boolean)[k].endsWith("%") ? n[k] * 255 : n[k])).concat(n[3] ?? 1) as [number, number, number, number];
  if (fn[1] === "cmyk") { const [c, m, y, k] = n.map((v) => (v > 1 ? v / 100 : v)); return [255 * (1 - c) * (1 - k), 255 * (1 - m) * (1 - k), 255 * (1 - y) * (1 - k)].map(Math.round).concat(1) as [number, number, number, number]; }
  const [h, sat, l] = [n[0], n[1] > 1 ? n[1] / 100 : n[1], n[2] > 1 ? n[2] / 100 : n[2]];
  const f = (k: number) => { const a = sat * Math.min(l, 1 - l), kk = (k + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(kk - 3, 9 - kk, 1)))); };
  return [f(0), f(8), f(4), n[3] ?? 1];
}
function colourInfo([r, g, b, a]: [number, number, number, number]) {
  const R = r / 255, G = g / 255, B = b / 255, mx = Math.max(R, G, B), mn = Math.min(R, G, B), l = (mx + mn) / 2, dl = mx - mn;
  const s = dl ? dl / (1 - Math.abs(2 * l - 1)) : 0, h = !dl ? 0 : mx === R ? 60 * (((G - B) / dl) % 6) : mx === G ? 60 * ((B - R) / dl + 2) : 60 * ((R - G) / dl + 4);
  const hh = Math.round((h + 360) % 360), k = 1 - mx, cmy = (v: number) => (k === 1 ? 0 : Math.round(((1 - v - k) / (1 - k)) * 100));
  const hexs = [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
  return { hex: `#${hexs}`, hexAlpha: `#${hexs}${Math.round(a * 255).toString(16).padStart(2, "0")}`, rgb: `rgb(${r}, ${g}, ${b})`, rgba: `rgba(${r}, ${g}, ${b}, ${a})`, hsl: `hsl(${hh}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%)`, hsla: `hsla(${hh}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%, ${a})`, cmyk: `cmyk(${cmy(R)}%, ${cmy(G)}%, ${cmy(B)}%, ${Math.round(k * 100)}%)` };
}

// ---------- Unix permissions ----------
function perms(s: string) {
  const t = s.trim();
  let mode: number, type = "";
  if (/^[0-7]{3,4}$/.test(t)) mode = parseInt(t, 8);
  else if (/^[-dlcbps]?[-r][-w][-xsS][-r][-w][-xsS][-r][-w][-xtT]$/.test(t)) {
    const p = t.length === 10 ? t.slice(1) : t; type = t.length === 10 ? t[0] : "";
    mode = 0;
    for (let i = 0; i < 9; i++) if (!"-ST".includes(p[i])) mode |= 1 << (8 - i);
    if (/[sS]/.test(p[2])) mode |= 0o4000; if (/[sS]/.test(p[5])) mode |= 0o2000; if (/[tT]/.test(p[8])) mode |= 0o1000;
  } else throw new Error("Give an octal mode (755, 4755) or a symbolic one (-rwxr-xr-x)");
  const rwx = (v: number, sp: boolean, ch: string) => `${v & 4 ? "r" : "-"}${v & 2 ? "w" : "-"}${sp ? (v & 1 ? ch : ch.toUpperCase()) : v & 1 ? "x" : "-"}`;
  const sym = rwx(mode >> 6, !!(mode & 0o4000), "s") + rwx(mode >> 3, !!(mode & 0o2000), "s") + rwx(mode, !!(mode & 0o1000), "t");
  const who = (v: number) => [v & 4 && "read", v & 2 && "write", v & 1 && "execute"].filter(Boolean).join(", ") || "none";
  return { octal: (mode & 0o7000 ? (mode >> 9).toString(8) : "") + (mode & 0o777).toString(8).padStart(3, "0"), symbolic: (type || "-") + sym, owner: who(mode >> 6), group: who(mode >> 3), others: who(mode), special: [mode & 0o4000 && "setuid", mode & 0o2000 && "setgid", mode & 0o1000 && "sticky"].filter(Boolean).join(", ") || "none", ...(type && { type: ({ "-": "regular file", d: "directory", l: "symbolic link", c: "character device", b: "block device", p: "named pipe", s: "socket" } as Record<string, string>)[type] }) };
}

// ---------- Phones ----------
function phone(input: string, def: string) {
  let d = input.replace(/[^\d+]/g, "");
  let cc: string | undefined;
  if (d.startsWith("+") || d.startsWith("00")) { d = d.replace(/^(\+|00)/, ""); for (const n of [3, 2, 1]) if (CALLING[d.slice(0, n)]) { cc = d.slice(0, n); d = d.slice(n); break; } if (!cc) throw new Error("Unknown country calling code"); }
  else { cc = CODE_OF[def.toUpperCase()]; if (!cc) throw new Error(`Unknown default country ${def}`); if (cc === "1" && d.length === 11 && d[0] === "1") d = d.slice(1); else if (TRUNK0.has(def.toUpperCase()) && d.startsWith("0")) d = d.slice(1); else if (def.toUpperCase() === "RU" && d.startsWith("8")) d = d.slice(1); }
  const country = CALLING[cc], nanp = cc === "1";
  const valid = nanp ? /^[2-9]\d{2}[2-9]\d{6}$/.test(d) : d.length >= 4 && cc.length + d.length <= 15;
  const group = (s: string): string => (s.length <= 4 ? s : s.length % 4 === 0 ? s.match(/.{4}/g)!.join(" ") : `${s.slice(0, s.length - Math.floor(s.length / 4) * 4 >= 2 ? s.length - Math.floor(s.length / 4) * 4 : s.length % 4 + 4)} ${group(s.slice(s.length - Math.floor(s.length / 4) * 4 >= 2 ? s.length - Math.floor(s.length / 4) * 4 : s.length % 4 + 4))}`.trim());
  const iso = country.split(" ").filter((x) => /^[A-Z]{2}$/.test(x));
  const national = nanp && d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : (iso.some((x) => TRUNK0.has(x)) ? "0" : "") + group(d);
  return { countryCode: `+${cc}`, countries: country, nationalNumber: d, valid, e164: `+${cc}${d}`, international: nanp && d.length === 10 ? `+1 ${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : `+${cc} ${group(d)}`, national, rfc3966: `tel:+${cc}-${nanp && d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : group(d).replace(/ /g, "-")}` };
}

// ---------- MIME encoded-words ----------
const CP1252: Record<number, number> = { 0x80: 0x20ac, 0x82: 0x201a, 0x83: 0x192, 0x84: 0x201e, 0x85: 0x2026, 0x86: 0x2020, 0x87: 0x2021, 0x88: 0x2c6, 0x89: 0x2030, 0x8a: 0x160, 0x8b: 0x2039, 0x8c: 0x152, 0x8e: 0x17d, 0x91: 0x2018, 0x92: 0x2019, 0x93: 0x201c, 0x94: 0x201d, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014, 0x98: 0x2dc, 0x99: 0x2122, 0x9a: 0x161, 0x9b: 0x203a, 0x9c: 0x153, 0x9e: 0x17e, 0x9f: 0x178 };
const charset = (b: Uint8Array, cs: string) => {
  const c = cs.toLowerCase();
  if (/^(utf-?8)$/.test(c)) return str(b);
  if (/^(iso-8859-1|latin1|us-ascii|ascii)$/.test(c)) return String.fromCharCode(...b);
  if (/^(windows-1252|cp1252)$/.test(c)) return String.fromCharCode(...Array.from(b, (x) => CP1252[x] ?? x));
  try { return new TextDecoder(c).decode(b); } catch { throw new Error(`Charset ${cs} is not supported on this device`); }
};
const mimeDecode = (s: string) => s.replace(/(=\?[^?]+\?[BbQq]\?[^?]*\?=)\s+(?==\?)/g, "$1").replace(/=\?([^?*]+)(?:\*[^?]*)?\?([BbQq])\?([^?]*)\?=/g, (_, cs: string, enc: string, t: string) => {
  const b = enc.toUpperCase() === "B" ? unb64(t) : latin1(t.replace(/_/g, " ").replace(/=([0-9a-f]{2})/gi, (__, h: string) => String.fromCharCode(parseInt(h, 16))));
  return charset(b, cs);
});

// ---------- Misc ----------
const human = (sec: number) => {
  if (sec < 1) return "instantly";
  const u: [string, number][] = [["millennium", 3.1536e10], ["century", 3.1536e9], ["year", 31536000], ["month", 2592000], ["day", 86400], ["hour", 3600], ["minute", 60], ["second", 1]];
  for (const [n, v] of u) if (sec >= v) { const k = Math.floor(sec / v); return k > 1e6 ? `${(sec / 3.1536e10).toExponential(2)} millennia` : `${k} ${n === "century" && k > 1 ? "centuries" : n === "millennium" && k > 1 ? "millennia" : n + (k > 1 ? "s" : "")}`; }
  return `${Math.round(sec)} seconds`;
};
const NANO = "useandom-26T198340PX75pxJACKVERYMINDBUSHWOLF_GQZbfghjklqvwyzrict";
const JWT = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c";
const TRANSFORMS: Record<string, (s: string) => string> = {
  "Base64 encode": (s) => b64(utf8(s)), "Base64 decode": (s) => str(unb64(s)), "URL encode": encodeURIComponent, "URL decode": (s) => decodeURIComponent(s.replace(/\+/g, " ")),
  "Hex encode": (s) => hex(utf8(s)), "Hex decode": (s) => str(Uint8Array.from(s.replace(/[^0-9a-f]/gi, "").match(/../g) ?? [], (h) => parseInt(h, 16))),
  "JSON format": (s) => JSON.stringify(JSON.parse(s), null, 2), "JSON minify": (s) => JSON.stringify(JSON.parse(s)), "JSON escape string": (s) => JSON.stringify(s), "JSON unescape string": (s) => String(JSON.parse(s)),
  "HTML escape": htmlEscape, "HTML unescape": htmlDecode, UPPERCASE: (s) => s.toUpperCase(), lowercase: (s) => s.toLowerCase(), "Title Case": (s) => s.replace(/\w\S*/g, cap),
  camelCase: (s) => words(s).map((w, i) => (i ? cap(w) : w.toLowerCase())).join(""), snake_case: (s) => words(s).map((w) => w.toLowerCase()).join("_"), "kebab-case": (s) => words(s).map((w) => w.toLowerCase()).join("-"),
  Slugify: (s) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""), "SHA-256": (s) => hex(sha256(utf8(s))),
  "Unix time → ISO": (s) => new Date(Number(s) * (s.trim().length > 11 ? 1 : 1000)).toISOString(), "ISO → Unix time": (s) => String(Math.floor(Date.parse(s) / 1000)), "Reverse": (s) => [...s].reverse().join(""), "Trim lines": (s) => lines(s).map((l) => l.trim()).join("\n"),
};

export const tools: Tool[] = [
  mk({
    id: "get-all-casings", name: "Get All Casings", summary: "Every upper/lower-case combination of the input.", group: "text",
    in: [{ name: "text" }],
    run: (i) => {
      const s = String(i.text ?? ""), pos = [...s].map((c, k) => (c.toLowerCase() !== c.toUpperCase() ? k : -1)).filter((k) => k >= 0);
      if (pos.length > 16) throw new Error("Too many letters (max 16: 65,536 lines)");
      const chars = [...s.toLowerCase()];
      return Array.from({ length: 2 ** pos.length }, (_, n) => { const c = chars.slice(); pos.forEach((p, b) => { if ((n >> b) & 1) c[p] = c[p].toUpperCase(); }); return c.join(""); }).join("\n");
    },
    tests: [[{ text: "ab" }, "ab\nAb\naB\nAB"], [{ text: "a1" }, "a1\nA1"]],
  }),
  mk({
    id: "get-time", name: "Get Time", summary: "The current time as a Unix timestamp in the unit you pick, or as ISO 8601.", group: "time",
    in: [{ name: "unit", kind: "choice", options: ["Seconds", "Milliseconds", "Microseconds", "Nanoseconds", "ISO 8601"], value: "Seconds" }],
    run: (i) => { const ms = Date.now(); return i.unit === "ISO 8601" ? new Date(ms).toISOString() : i.unit === "Milliseconds" ? String(ms) : i.unit === "Microseconds" ? `${ms}000` : i.unit === "Nanoseconds" ? `${ms}000000` : String(Math.floor(ms / 1000)); },
    tests: [[{}, (o) => Math.abs(Number(o) - Date.now() / 1000) < 5], [{ unit: "ISO 8601" }, (o) => /^\d{4}-\d\d-\d\dT/.test(String(o))]],
  }),
  mk({
    id: "git-branch-name", name: "Git Branch Name Generator", summary: "Turn a ticket and title into a tidy branch name like feature/ABC-123-add-login.", group: "dev",
    in: [{ name: "type", kind: "choice", options: ["feature", "fix", "hotfix", "chore", "docs", "refactor", "test", "release"], value: "feature" }, { name: "ticket", label: "Ticket (optional)" }, { name: "title" }, { name: "maxLength", label: "Max length", kind: "number", value: 60 }],
    run: (i) => {
      const slug = String(i.title ?? "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      const t = String(i.ticket ?? "").trim().replace(/[^A-Za-z0-9-]+/g, "-");
      const name = `${i.type}/${[t, slug].filter(Boolean).join("-")}`;
      return name.slice(0, Math.max(10, Number(i.maxLength) || 60)).replace(/[-/]+$/, "");
    },
    tests: [[{ ticket: "ABC-123", title: "Add login page!" }, "feature/ABC-123-add-login-page"], [{ type: "fix", title: "Crash when opening café menu", maxLength: 20 }, "fix/crash-when-openi"]],
  }),
  mk({
    id: "git-commands", name: "Git Command Reference", summary: "Search everyday git commands by name or what they do.", group: "dev",
    in: [{ name: "query", label: "Search" }],
    run: (i) => { const q = String(i.query ?? "").toLowerCase().trim(); const hits = GIT.filter((g) => !q || g.join(" ").toLowerCase().includes(q)); return hits.length ? hits.map(([c, cmd, d]) => `[${c}] ${cmd}\n    ${d}`).join("\n") : "No matching command"; },
    tests: [[{ query: "stash pop" }, "[Stash] git stash pop\n    Re-apply the last stash"], [{ query: "undo" }, (o) => String(o).includes("git reset --soft HEAD~1") && String(o).includes("git revert <commit>")]],
  }),
  mk({
    id: "git-memo", name: "Git Memo", summary: "A compact git cheat sheet in Markdown, whole or one section.", group: "dev",
    in: [{ name: "section", kind: "choice", options: ["All", ...new Set(GIT.map((g) => g[0]))], value: "All" }],
    run: (i) => [...new Set(GIT.map((g) => g[0]))].filter((s) => i.section === "All" || s === i.section).map((s) => `## ${s}\n\n${GIT.filter((g) => g[0] === s).map(([, c, d]) => `- \`${c}\`: ${d}`).join("\n")}`).join("\n\n"),
    tests: [[{ section: "Tags" }, "## Tags\n\n- `git tag v1.0.0`: Tag the current commit\n- `git push --tags`: Push tags"], [{}, (o) => String(o).startsWith("## Setup") && String(o).includes("## History")]],
  }),
  mk({
    id: "github-url-parser", name: "GitHub URL Parser", summary: "Break a GitHub URL into owner, repo, branch, path, issue/PR number and clone/raw links.", group: "dev",
    in: [{ name: "url" }],
    run: (i) => {
      const u = String(i.url ?? "").trim();
      const ssh = u.match(/^git@github\.com:([^/]+)\/(.+?)(?:\.git)?$/);
      const raw = u.match(/^https?:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)\/(.+)$/);
      let owner: string, repo: string, o: Record<string, unknown> = {};
      if (ssh) [, owner, repo] = ssh;
      else if (raw) { [, owner, repo] = raw; o = { type: "raw file", branch: raw[3], path: raw[4] }; }
      else {
        const m = u.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/?#]+)(?:\/([^/?#]+))?(?:\/([^?#]*))?/);
        if (!m) throw new Error("Not a GitHub URL");
        owner = m[1]; repo = (m[2] ?? "").replace(/\.git$/, "");
        const rest = (m[3] ?? "").split("/").filter(Boolean);
        if (!repo) return { type: "user or organisation", owner, url: `https://github.com/${owner}` };
        const [kind, a, ...more] = rest;
        o = !kind ? { type: "repository" } : kind === "tree" || kind === "blob" ? { type: kind === "tree" ? "directory" : "file", branch: a, path: more.join("/") || undefined } : kind === "issues" || kind === "pull" ? { type: kind === "pull" ? "pull request" : "issue", number: Number(a) || undefined } : kind === "commit" ? { type: "commit", sha: a } : kind === "releases" && a === "tag" ? { type: "release", tag: more[0] } : { type: kind };
      }
      return Object.fromEntries(Object.entries({ owner, repo, ...o, url: `https://github.com/${owner}/${repo}`, cloneHttps: `https://github.com/${owner}/${repo}.git`, cloneSsh: `git@github.com:${owner}/${repo}.git`, rawUrl: o.type === "file" || o.type === "raw file" ? `https://raw.githubusercontent.com/${owner}/${repo}/${o.branch}/${o.path}` : undefined }).filter(([, v]) => v !== undefined));
    },
    tests: [
      [{ url: "https://github.com/facebook/react/blob/main/packages/react/index.js" }, { owner: "facebook", repo: "react", type: "file", branch: "main", path: "packages/react/index.js", url: "https://github.com/facebook/react", cloneHttps: "https://github.com/facebook/react.git", cloneSsh: "git@github.com:facebook/react.git", rawUrl: "https://raw.githubusercontent.com/facebook/react/main/packages/react/index.js" }],
      [{ url: "git@github.com:owner/my-repo.git" }, (o) => (o as Record<string, string>).repo === "my-repo"], [{ url: "github.com/a/b/pull/42" }, (o) => (o as Record<string, unknown>).number === 42 && (o as Record<string, unknown>).type === "pull request"],
    ],
  }),
  mk({
    id: "gitignore-generator", name: "Gitignore Generator", summary: "Combine .gitignore rules for your languages, tools and operating systems.", group: "dev",
    in: [{ name: "templates", label: `Templates (comma-separated: ${Object.keys(GITIGNORE).join(", ")})`, value: "Node, macOS" }],
    run: (i) => {
      const names = String(i.templates ?? "").split(/[,\s]+/).filter(Boolean), seen = new Set<string>(), out: string[] = [];
      for (const n of names) {
        const key = Object.keys(GITIGNORE).find((k) => k.toLowerCase() === n.toLowerCase());
        if (!key) throw new Error(`No template "${n}". Choose from: ${Object.keys(GITIGNORE).join(", ")}`);
        const rules = GITIGNORE[key].filter((r) => !seen.has(r)); rules.forEach((r) => seen.add(r));
        out.push(`# ${key}\n${rules.join("\n")}`);
      }
      return out.join("\n\n");
    },
    tests: [[{ templates: "macos" }, "# macOS\n.DS_Store\n.AppleDouble\n.LSOverride\n._*\n.Spotlight-V100\n.Trashes"], [{ templates: "Node, Dotenv" }, (o) => String(o).includes("node_modules/") && String(o).split("\n").filter((l) => l === ".env").length === 1]],
  }),
  mk({
    id: "html-decode", name: "HTML Decoder", summary: "Turn HTML entities (named, decimal, hex) back into characters.", group: "encode",
    in: [{ name: "text", kind: "long" }],
    run: (i) => htmlDecode(String(i.text ?? "")),
    tests: [[{ text: "&lt;p&gt;caf&eacute; &amp; &#169; &#x263A; &hearts; &Omega;&sigmaf;" }, "<p>café & © ☺ ♥ Ως"], [{ text: "&notanentity; &amp" }, "&notanentity; &amp"]],
  }),
  mk({
    id: "html-entities--jellykit", name: "HTML Encoder", summary: "Escape text for HTML: just the special characters, or every non-ASCII character as named or numeric entities.", group: "encode",
    in: [{ name: "text", kind: "long" }, { name: "mode", kind: "choice", options: ["Special characters", "Named entities", "Decimal entities", "Hex entities"], value: "Special characters" }],
    run: (i) => {
      const s = htmlEscape(String(i.text ?? ""));
      if (i.mode === "Special characters") return s;
      return Array.from(s, (c) => { const cp = c.codePointAt(0)!; if (cp < 128) return c; if (i.mode === "Named entities" && BY_CODE.has(cp)) return `&${BY_CODE.get(cp)};`; return i.mode === "Hex entities" ? `&#x${cp.toString(16)};` : `&#${cp};`; }).join("");
    },
    tests: [[{ text: `<a href="x">Tom & 'Jerry'</a>` }, "&lt;a href=&quot;x&quot;&gt;Tom &amp; &#39;Jerry&#39;&lt;/a&gt;"], [{ text: "café €5 😀", mode: "Named entities" }, "caf&eacute; &euro;5 &#128512;"], [{ text: "é", mode: "Hex entities" }, "&#xe9;"]],
  }),
  mk({
    id: "html-entities--it-tools", name: "HTML Entities", summary: "Escape or unescape HTML entities.", group: "encode",
    in: [{ name: "text", kind: "long" }, { name: "direction", kind: "choice", options: ["Escape", "Unescape"], value: "Escape" }],
    run: (i) => (i.direction === "Unescape" ? htmlDecode : htmlEscape)(String(i.text ?? "")),
    tests: [[{ text: "<b>\"Hi\" & bye</b>" }, "&lt;b&gt;&quot;Hi&quot; &amp; bye&lt;/b&gt;"], [{ text: "&lt;b&gt;&#39;x&#39;", direction: "Unescape" }, "<b>'x'"]],
  }),
  mk({
    id: "html-minifier", name: "HTML Minifier", summary: "Shrink HTML: drop comments and collapse whitespace while keeping pre, textarea, script and style intact.", group: "dev",
    in: [{ name: "html", kind: "long" }, { name: "keepComments", label: "Keep comments", kind: "bool", value: false }],
    run: (i) => {
      const keep: string[] = [];
      let s = String(i.html ?? "").replace(/<(pre|textarea|script|style)\b[\s\S]*?<\/\1>/gi, (m) => `\u0000${keep.push(m) - 1}\u0000`);
      if (!i.keepComments) s = s.replace(/<!--(?!\[if)[\s\S]*?-->/g, "");
      s = s.replace(/\s+/g, " ").replace(/>\s+(?=<|\u0000)/g, ">").replace(/(\u0000\d+\u0000)\s+(?=<)/g, "$1").replace(/\s+(\/?>)/g, "$1").trim();
      return s.replace(/\u0000(\d+)\u0000/g, (_, n: string) => keep[+n]);
    },
    tests: [[{ html: "<!-- c -->\n<div class=\"a\">\n  <p>  Hello   world </p>\n  <pre>  keep\n  this</pre>\n</div>\n" }, '<div class="a"><p> Hello world </p><pre>  keep\n  this</pre></div>'], [{ html: "<p>a</p> <!-- x -->", keepComments: true }, "<p>a</p><!-- x -->"]],
  }),
  mk({
    id: "html-playground", name: "HTML / CSS / JS Playground", summary: "Combine HTML, CSS and JavaScript into one self-contained page you can open or share.", group: "dev",
    in: [{ name: "html", label: "HTML (body)", kind: "long", value: "<h1>Hello</h1>" }, { name: "css", label: "CSS", kind: "long" }, { name: "js", label: "JavaScript", kind: "long" }, { name: "title", value: "Playground" }],
    run: (i) => file("playground.html", `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${htmlEscape(String(i.title ?? ""))}</title>\n<style>\n${String(i.css ?? "")}\n</style>\n</head>\n<body>\n${String(i.html ?? "")}\n<script>\n${String(i.js ?? "").replace(/<\/script/gi, "<\\/script")}\n</script>\n</body>\n</html>\n`, "text/html"),
    tests: [[{ html: "<p id=x>Hi</p>", css: "p{color:red}", js: "document.getElementById('x').textContent='Yo'" }, (o) => { const t = str((o as { data: Uint8Array }).data); return t.includes("<style>\np{color:red}\n</style>") && t.includes("<p id=x>Hi</p>") && t.includes("textContent='Yo'"); }], [{ js: "a='</script>'" }, (o) => str((o as { data: Uint8Array }).data).includes("a='<\\/script>'")]],
  }),
  mk({
    id: "html-wysiwyg-editor", name: "HTML Rich Text Writer", summary: "Write formatted text with simple marks (# headings, **bold**, *italic*, lists, links, code) and get clean HTML.", group: "dev",
    in: [{ name: "text", kind: "long" }],
    run: (i) => markup(String(i.text ?? "")),
    tests: [[{ text: "# Title\nSome **bold** and *italic* with [a link](https://example.com).\n\n- one\n- two & three\n\n```\n<code>\n```" }, '<h1>Title</h1>\n<p>Some <strong>bold</strong> and <em>italic</em> with <a href="https://example.com">a link</a>.</p>\n<ul>\n<li>one</li>\n<li>two &amp; three</li>\n</ul>\n<pre><code>&lt;code&gt;</code></pre>'], [{ text: "1. a\n2. b" }, "<ol>\n<li>a</li>\n<li>b</li>\n</ol>"]],
  }),
  mk({
    id: "jwt-parser", name: "JWT Parser", summary: "Decode a JSON Web Token's header and claims, with readable dates (no signature check).", group: "crypto",
    in: [{ name: "token", kind: "long" }],
    run: (i) => {
      const p = String(i.token ?? "").trim().split(".");
      if (p.length < 2) throw new Error("A JWT has dot-separated header.payload.signature parts");
      const dec = (s: string) => JSON.parse(str(unb64(s.replace(/-/g, "+").replace(/_/g, "/"))));
      const header = dec(p[0]), payload = dec(p[1]), dates: Record<string, string> = {};
      for (const k of ["iat", "nbf", "exp", "auth_time"]) if (typeof payload[k] === "number") dates[k] = new Date(payload[k] * 1000).toISOString();
      if (typeof payload.exp === "number") dates.status = payload.exp * 1000 < Date.now() ? "expired" : "not expired";
      return { header, payload, ...(Object.keys(dates).length && { dates }), signature: p[2] ?? "" };
    },
    tests: [[{ token: JWT }, { header: { alg: "HS256", typ: "JWT" }, payload: { sub: "1234567890", name: "John Doe", iat: 1516239022 }, dates: { iat: "2018-01-18T01:30:22.000Z" }, signature: "SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c" }], [{ token: "eyJhbGciOiJub25lIn0.eyJleHAiOjF9." }, (o) => (o as { dates: { status: string } }).dates.status === "expired"]],
  }),
  mk({
    id: "keyboard-tester", name: "Keyboard Inspector", summary: "For each character you type, the JavaScript key, code and keyCode a US keyboard would report.", group: "dev",
    in: [{ name: "text", label: "Type here" }],
    run: (i) => [...String(i.text ?? "")].map((c) => { const k = keyInfo(c); return `${JSON.stringify(c)}  key=${k.key}  code=${k.code}  keyCode=${k.keyCode}${k.shift ? "  +Shift" : ""}`; }).join("\n"),
    tests: [[{ text: "aA!" }, '"a"  key=a  code=KeyA  keyCode=65\n"A"  key=A  code=KeyA  keyCode=65  +Shift\n"!"  key=!  code=Digit1  keyCode=49  +Shift'], [{ text: " " }, '" "  key=   code=Space  keyCode=32']],
  }),
  mk({
    id: "keycode-info", name: "Keycode Info", summary: "Look up a key by name, character or keyCode: key, code, keyCode, which and location.", group: "dev",
    in: [{ name: "key", label: "Key (e.g. Enter, a, 13)" }],
    run: (i) => keyInfo(String(i.key ?? "").trim() || " "),
    tests: [[{ key: "Enter" }, { key: "Enter", code: "Enter", keyCode: 13, which: 13, location: "0 (standard)", shift: false }], [{ key: "37" }, (o) => (o as { code: string }).code === "ArrowLeft"], [{ key: "Shift" }, (o) => (o as { location: string }).location === "1 (left)"]],
  }),
  mk({
    id: "list-converter", name: "List Converter", summary: "Clean and reshape a list: trim, dedupe, sort, change case, wrap items and join with any separator.", group: "text",
    in: [{ name: "list", kind: "long" }, { name: "trim", kind: "bool", value: true }, { name: "dedupe", label: "Remove duplicates", kind: "bool", value: false }, { name: "sort", kind: "choice", options: ["None", "A→Z", "Z→A", "Reverse"], value: "None" }, { name: "lowercase", kind: "bool", value: false }, { name: "itemPrefix", label: "Item prefix" }, { name: "itemSuffix", label: "Item suffix" }, { name: "separator", label: "Join with (\\n for new line)", value: ", " }, { name: "listPrefix", label: "List prefix" }, { name: "listSuffix", label: "List suffix" }],
    run: (i) => {
      let items = String(i.list ?? "").split(/\r?\n|,(?![^"]*"(?:[^"]*"[^"]*")*[^"]*$)/).map((x) => (i.trim ? x.trim() : x)).filter((x) => x !== "");
      if (i.lowercase) items = items.map((x) => x.toLowerCase());
      if (i.dedupe) items = [...new Set(items)];
      if (i.sort === "A→Z") items.sort((a, b) => a.localeCompare(b, undefined, { numeric: true })); else if (i.sort === "Z→A") items.sort((a, b) => b.localeCompare(a, undefined, { numeric: true })); else if (i.sort === "Reverse") items.reverse();
      const sep = String(i.separator ?? "").replace(/\\n/g, "\n").replace(/\\t/g, "\t");
      return `${i.listPrefix ?? ""}${items.map((x) => `${i.itemPrefix ?? ""}${x}${i.itemSuffix ?? ""}`).join(sep)}${i.listSuffix ?? ""}`;
    },
    tests: [[{ list: " pear\napple\npear\nBanana ", dedupe: true, sort: "A→Z", itemPrefix: "'", itemSuffix: "'", listPrefix: "[", listSuffix: "]" }, "['apple', 'Banana', 'pear']"], [{ list: "a, b, c", separator: "\\n" }, "a\nb\nc"]],
  }),
  mk({
    id: "local-developer-transformations-as-a-toolbox-concept", name: "Developer Transform Toolbox", summary: "One box for everyday developer transforms: Base64, URL, hex, JSON, HTML, case, slug, SHA-256, Unix time.", group: "dev",
    in: [{ name: "text", kind: "long" }, { name: "transform", kind: "choice", options: Object.keys(TRANSFORMS), value: "Base64 encode" }],
    run: (i) => TRANSFORMS[String(i.transform)](String(i.text ?? "")),
    tests: [[{ text: "hello" }, "aGVsbG8="], [{ text: "Hello World from Utopia", transform: "snake_case" }, "hello_world_from_utopia"], [{ text: '{"a":1}', transform: "JSON format" }, '{\n  "a": 1\n}'], [{ text: "1700000000", transform: "Unix time → ISO" }, "2023-11-14T22:13:20.000Z"]],
  }),
  mk({
    id: "meta-tag-generator", name: "Meta Tag Generator", summary: "Generate HTML meta tags for SEO, Open Graph and Twitter cards.", group: "dev",
    in: [{ name: "title" }, { name: "description", kind: "long" }, { name: "url" }, { name: "image", label: "Image URL" }, { name: "siteName", label: "Site name" }, { name: "twitter", label: "Twitter @handle" }, { name: "type", kind: "choice", options: ["website", "article", "product", "profile"], value: "website" }],
    run: (i) => {
      const a = (v: unknown) => htmlEscape(String(v ?? "")), t: string[] = [];
      if (i.title) t.push(`<title>${a(i.title)}</title>`, `<meta name="title" content="${a(i.title)}">`);
      if (i.description) t.push(`<meta name="description" content="${a(i.description)}">`);
      t.push(`<meta property="og:type" content="${a(i.type)}">`);
      for (const [k, v] of [["url", i.url], ["title", i.title], ["description", i.description], ["image", i.image], ["site_name", i.siteName]]) if (v) t.push(`<meta property="og:${k}" content="${a(v)}">`);
      t.push(`<meta name="twitter:card" content="${i.image ? "summary_large_image" : "summary"}">`);
      for (const [k, v] of [["title", i.title], ["description", i.description], ["image", i.image], ["site", i.twitter ? "@" + String(i.twitter).replace(/^@/, "") : ""]]) if (v) t.push(`<meta name="twitter:${k}" content="${a(v)}">`);
      if (i.url) t.push(`<link rel="canonical" href="${a(i.url)}">`);
      return t.join("\n");
    },
    tests: [[{ title: "Utopia", description: "Apps & tools", url: "https://example.com", twitter: "utopia" }, '<title>Utopia</title>\n<meta name="title" content="Utopia">\n<meta name="description" content="Apps &amp; tools">\n<meta property="og:type" content="website">\n<meta property="og:url" content="https://example.com">\n<meta property="og:title" content="Utopia">\n<meta property="og:description" content="Apps &amp; tools">\n<meta name="twitter:card" content="summary">\n<meta name="twitter:title" content="Utopia">\n<meta name="twitter:description" content="Apps &amp; tools">\n<meta name="twitter:site" content="@utopia">\n<link rel="canonical" href="https://example.com">'], [{ title: "x", image: "https://e.com/a.png" }, (o) => String(o).includes('twitter:card" content="summary_large_image"')]],
  }),
  mk({
    id: "mime-types", name: "MIME Types", summary: "Find the MIME type for a file extension, or the extensions for a MIME type.", group: "dev",
    in: [{ name: "query", label: "Extension or MIME type" }],
    run: (i) => {
      const q = String(i.query ?? "").trim().toLowerCase().replace(/^.*\./, (m) => (m.includes("/") ? m : ""));
      if (q.includes("/")) { const ex = Object.entries(MIME).filter(([, m]) => m === q).map(([e]) => "." + e); return ex.length ? ex.join(", ") : `No known extension for ${q}`; }
      if (!q) return Object.entries(MIME).map(([e, m]) => `.${e}  ${m}`).join("\n");
      return MIME[q] ?? `Unknown extension .${q}`;
    },
    tests: [[{ query: "photo.JPG" }, "image/jpeg"], [{ query: "application/json" }, ".json"], [{ query: "text/javascript" }, ".js, .mjs"]],
  }),
  mk({
    id: "mimedecoding", name: "MIME Decoding", summary: "Decode MIME encoded-words in email headers (=?charset?B/Q?…?=).", group: "encode",
    in: [{ name: "text", kind: "long" }],
    run: (i) => mimeDecode(String(i.text ?? "")),
    tests: [[{ text: "Subject: =?UTF-8?B?w4lsw6hudCDinJM=?=" }, "Subject: Élènt ✓"], [{ text: "=?ISO-8859-1?Q?Caf=E9_cr=E8me?= =?ISO-8859-1?Q?_au_lait?=" }, "Café crème au lait"], [{ text: "=?windows-1252?Q?=93quoted=94?=" }, "“quoted”"]],
  }),
  mk({
    id: "morse-code", name: "Morse Code Translator", summary: "Translate text to Morse code and back.", group: "encode",
    in: [{ name: "text", kind: "long" }, { name: "direction", kind: "choice", options: ["Encode", "Decode"], value: "Encode" }, { name: "dot", value: "." }, { name: "dash", value: "-" }],
    run: (i) => {
      const dot = String(i.dot || "."), dash = String(i.dash || "-"), s = String(i.text ?? "");
      if (i.direction === "Encode") return s.toUpperCase().trim().split(/\s+/).map((w) => [...w].map((c) => { const m = MORSE[c]; if (!m) throw new Error(`No Morse code for "${c}"`); return m.replace(/\./g, "\0").replace(/-/g, dash).replace(/\0/g, dot); }).join(" ")).join(" / ");
      return s.trim().split(/\s*[/|]\s*|\s{3,}|\n/).map((w) => w.split(/\s+/).filter(Boolean).map((c) => UNMORSE[c.split(dot).join(".").split(dash).join("-")] ?? "?").join("")).join(" ");
    },
    tests: [[{ text: "SOS help" }, "... --- ... / .... . .-.. .--."], [{ text: "... --- ... / .... . .-.. .--.", direction: "Decode" }, "SOS HELP"], [{ text: "e t", dot: "·", dash: "−" }, "· / −"]],
  }),
  mk({
    id: "nanoid-generator", name: "Nano ID Generator", summary: "Generate secure random Nano IDs with any size and alphabet.", group: "dev",
    in: [{ name: "size", kind: "number", value: 21 }, { name: "count", kind: "number", value: 1 }, { name: "alphabet", value: "" }],
    run: (i) => {
      const a = String(i.alphabet || NANO), size = Math.max(1, Math.min(512, Number(i.size) || 21));
      if (a.length < 2 || a.length > 256) throw new Error("The alphabet needs 2–256 characters");
      const mask = (2 << (31 - Math.clz32((a.length - 1) | 1))) - 1;
      const one = () => { let id = ""; while (id.length < size) for (const b of rand(Math.ceil((1.6 * mask * size) / a.length))) { const k = b & mask; if (k < a.length) id += a[k]; if (id.length === size) break; } return id; };
      return Array.from({ length: Math.max(1, Math.min(1000, Number(i.count) || 1)) }, one).join("\n");
    },
    tests: [[{}, (o) => /^[A-Za-z0-9_-]{21}$/.test(String(o))], [{ size: 8, count: 5, alphabet: "abc" }, (o) => String(o).split("\n").length === 5 && String(o).split("\n").every((x) => /^[abc]{8}$/.test(x))]],
  }),
  mk({
    id: "numberwang", name: "Numberwang", summary: "Is it Numberwang? A just-for-fun game show judge (deterministic for each number).", group: "number",
    in: [{ name: "input", label: "Your number" }],
    run: (i) => {
      const s = String(i.input ?? "").trim();
      if (!s) return "Let's play Numberwang! Give me a number.";
      if (!/^-?\d+(\.\d+)?$/.test(s)) return "Sorry, that's not even a number. Let's rotate the board!";
      const h = sha256(utf8(s))[0];
      return h % 4 === 0 ? "That's Numberwang!" : h % 4 === 1 ? "Sorry, that's not Numberwang." : h % 4 === 2 ? "That's... Wangernumb!" : "Ooh, so close. Not Numberwang.";
    },
    tests: [[{ input: "42" }, (o) => /Numberwang|Wangernumb/.test(String(o))], [{ input: "cheese" }, "Sorry, that's not even a number. Let's rotate the board!"]],
  }),
  mk({
    id: "numeronym-generator", name: "Numeronym Generator", summary: "Shorten long words to numeronyms like i18n and a11y.", group: "text",
    in: [{ name: "text" }],
    run: (i) => String(i.text ?? "").replace(/[A-Za-zÀ-ɏ]{4,}/g, (w) => `${w[0]}${w.length - 2}${w[w.length - 1]}`),
    tests: [[{ text: "internationalization" }, "i18n"], [{ text: "accessibility and localization of Kubernetes" }, "a11y and l10n of K8s"]],
  }),
  mk({
    id: "offset-checker", name: "Offset Checker", summary: "Compare samples character by character and show which positions match in all of them.", group: "text",
    in: [{ name: "input", label: "Samples (separated by a blank line)", kind: "long" }],
    run: (i) => {
      const s = String(i.input ?? "").split(/\r?\n\s*\r?\n/).map((x) => x.replace(/\r?\n$/, "")).filter(Boolean);
      if (s.length < 2) throw new Error("Give at least two samples separated by a blank line");
      const n = Math.max(...s.map((x) => x.length)), same = Array.from({ length: n }, (_, k) => s.every((x) => x[k] !== undefined && x[k] === s[0][k]));
      const runs: string[] = []; for (let k = 0; k < n; ) { if (!same[k]) { k++; continue; } let e = k; while (e + 1 < n && same[e + 1]) e++; runs.push(e > k ? `${k}-${e}` : `${k}`); k = e + 1; }
      return [...s.map((x) => Array.from(x, (c, k) => (same[k] ? c : "·")).join("")), "", `Matching offsets: ${runs.join(", ") || "none"}`].join("\n");
    },
    tests: [[{ input: "VGhpcyBpcyBh\n\nVGhpcyBpcyBo\n\nVGhpcyBpcyBy" }, "VGhpcyBpcyB·\nVGhpcyBpcyB·\nVGhpcyBpcyB·\n\nMatching offsets: 0-10"], [{ input: "abc\n\nxbz" }, "·b·\n·b·\n\nMatching offsets: 1"]],
  }),
  mk({
    id: "pad-lines", name: "Pad Lines", summary: "Pad every line at the start or end to a set length with a chosen character.", group: "text",
    in: [{ name: "text", kind: "long" }, { name: "position", kind: "choice", options: ["Start", "End"], value: "Start" }, { name: "length", kind: "number", value: 5 }, { name: "char", label: "Character", value: " " }],
    run: (i) => lines(i.text).map((l) => (i.position === "End" ? l.padEnd(Number(i.length), String(i.char || " ")) : l.padStart(Number(i.length), String(i.char || " ")))).join("\n"),
    tests: [[{ text: "1\n22\n333", char: "0", length: 4 }, "0001\n0022\n0333"], [{ text: "ab", position: "End", length: 4, char: "." }, "ab.."]],
  }),
  mk({
    id: "parse-colour-code", name: "Parse Colour Code", summary: "Read a colour in hex, rgb(a), hsl(a), cmyk or a basic name and show it in every format.", group: "design",
    in: [{ name: "colour", value: "#ff6600" }],
    run: (i) => colourInfo(parseColour(String(i.colour))),
    tests: [[{ colour: "#ff6600" }, { hex: "#ff6600", hexAlpha: "#ff6600ff", rgb: "rgb(255, 102, 0)", rgba: "rgba(255, 102, 0, 1)", hsl: "hsl(24, 100%, 50%)", hsla: "hsla(24, 100%, 50%, 1)", cmyk: "cmyk(0%, 60%, 100%, 0%)" }], [{ colour: "hsl(120, 100%, 25%)" }, (o) => (o as { hex: string }).hex === "#008000"], [{ colour: "rebeccapurple" }, (o) => (o as { rgb: string }).rgb === "rgb(102, 51, 153)"], [{ colour: "rgba(0, 0, 255, 0.5)" }, (o) => (o as { hexAlpha: string }).hexAlpha === "#0000ff80"]],
  }),
  mk({
    id: "parse-date-time", name: "Parse Date Time", summary: "Read a date/time in a given format and timezone and show its details: weekday, day of year, week, quarter, Unix time.", group: "time",
    in: [{ name: "input", label: "Date/time" }, { name: "format", label: "Input format (Auto, X = Unix s, x = ms, or tokens like DD/MM/YYYY HH:mm)", value: "Auto" }, { name: "timezone", value: "UTC" }],
    run: (i) => { const tz = offsetMin(String(i.timezone)); return dateInfo(parseWithFormat(String(i.input ?? ""), String(i.format || "Auto"), tz), tz, String(i.timezone)); },
    tests: [[{ input: "01/04/2016 09:00", format: "DD/MM/YYYY HH:mm" }, "Date: Friday 1st April 2016\nTime: 09:00:00\nPeriod: AM\nTimezone: UTC\nUTC offset: +0000\nLeap year: true\nDays in this month: 30\nDay of year: 92\nISO week number: 13\nQuarter: 2\nUnix time: 1459501200\nISO 8601: 2016-04-01T09:00:00.000Z"],
      [{ input: "1700000000", format: "X", timezone: "+05:30" }, (o) => String(o).includes("Time: 03:43:20") && String(o).includes("Date: Wednesday 15th November 2023")], [{ input: "March 3rd, 2021 7:05 PM", format: "MMMM Do, YYYY h:mm A" }, (o) => String(o).includes("ISO 8601: 2021-03-03T19:05:00.000Z")]],
  }),
  mk({
    id: "parse-object-idtimestamp", name: "Parse ObjectId Timestamp", summary: "Read the creation time (and other parts) of a MongoDB ObjectId.", group: "dev",
    in: [{ name: "id", label: "ObjectId" }],
    run: (i) => { const s = String(i.id ?? "").trim().replace(/^ObjectId\(["']?|["']?\)$/g, ""); if (!/^[0-9a-f]{24}$/i.test(s)) throw new Error("An ObjectId is 24 hex characters"); const t = parseInt(s.slice(0, 8), 16); return { timestamp: new Date(t * 1000).toISOString(), unix: t, random: s.slice(8, 18), counter: parseInt(s.slice(18), 16) }; },
    tests: [[{ id: "5f1d7f6e1c9d440000a1b2c3" }, { timestamp: "2020-07-26T13:04:46.000Z", unix: 1595768686, random: "1c9d440000", counter: 10597059 }], [{ id: 'ObjectId("000000000000000000000000")' }, (o) => (o as { unix: number }).unix === 0]],
  }),
  mk({
    id: "parse-unixfile-permissions", name: "Parse Unix File Permissions", summary: "Convert between octal (755) and symbolic (-rwxr-xr-x) permissions and explain them.", group: "dev",
    in: [{ name: "input", label: "Permissions", value: "755" }],
    run: (i) => perms(String(i.input)),
    tests: [[{ input: "755" }, { octal: "755", symbolic: "-rwxr-xr-x", owner: "read, write, execute", group: "read, execute", others: "read, execute", special: "none" }], [{ input: "drwsr-x--T" }, { octal: "5750", symbolic: "drwsr-x--T", owner: "read, write, execute", group: "read, execute", others: "none", special: "setuid, sticky", type: "directory" }], [{ input: "1777" }, (o) => (o as { symbolic: string }).symbolic === "-rwxrwxrwt"]],
  }),
  mk({
    id: "pascal-case", name: "PascalCase", summary: "Convert text to PascalCase.", group: "text",
    in: [{ name: "text", kind: "long" }],
    run: (i) => lines(i.text).map((l) => words(l).map(cap).join("")).join("\n"),
    tests: [[{ text: "hello world_from-utopia" }, "HelloWorldFromUtopia"], [{ text: "XMLHttpRequest id" }, "XmlHttpRequestId"]],
  }),
  mk({
    id: "path-case", name: "path/case", summary: "Convert text to path/case (lowercase words joined by slashes).", group: "text",
    in: [{ name: "text", kind: "long" }],
    run: (i) => lines(i.text).map((l) => words(l).map((w) => w.toLowerCase()).join("/")).join("\n"),
    tests: [[{ text: "Hello World fromUtopia" }, "hello/world/from/utopia"], [{ text: "snake_case_value" }, "snake/case/value"]],
  }),
  mk({
    id: "password-strength-analyser", name: "Password Strength Analyser", summary: "Estimate a password's entropy and how long brute force would take (all on your device).", group: "crypto",
    in: [{ name: "password", kind: "secret" }, { name: "guessesPerSecond", label: "Attacker guesses per second", kind: "number", value: 1e9 }],
    run: (i) => {
      const p = String(i.password ?? ""), set = (/[a-z]/.test(p) ? 26 : 0) + (/[A-Z]/.test(p) ? 26 : 0) + (/\d/.test(p) ? 10 : 0) + (/[^\w\s]|_/.test(p) ? 32 : 0) + (/\s/.test(p) ? 1 : 0) + (/[^\x00-\x7f]/.test(p) ? 100 : 0);
      const len = [...p].length, entropy = len && set ? len * Math.log2(set) : 0, secs = 2 ** entropy / (Number(i.guessesPerSecond) || 1e9) / 2;
      return { length: len, characterSetSize: set, entropyBits: +entropy.toFixed(1), crackTime: human(secs), score: Math.round(Math.min(100, (entropy / 128) * 100)), verdict: entropy < 28 ? "very weak" : entropy < 36 ? "weak" : entropy < 60 ? "reasonable" : entropy < 128 ? "strong" : "very strong" };
    },
    tests: [[{ password: "abc" }, { length: 3, characterSetSize: 26, entropyBits: 14.1, crackTime: "instantly", score: 11, verdict: "very weak" }], [{ password: "Tr0ub4dor&3xyzQ!" }, (o) => (o as { characterSetSize: number }).characterSetSize === 94 && (o as { verdict: string }).verdict === "strong"]],
  }),
  mk({
    id: "phone-parser-and-formatter", name: "Phone Parser and Formatter", summary: "Parse a phone number and format it as E.164, international, national and tel: link.", group: "business",
    in: [{ name: "phone" }, { name: "country", label: "Default country (ISO code)", value: "US" }],
    run: (i) => phone(String(i.phone ?? ""), String(i.country || "US")),
    tests: [[{ phone: "+1 202-555-0123" }, { countryCode: "+1", countries: "US CA PR + NANP", nationalNumber: "2025550123", valid: true, e164: "+12025550123", international: "+1 202-555-0123", national: "(202) 555-0123", rfc3966: "tel:+1-202-555-0123" }],
      [{ phone: "020 7946 0018", country: "GB" }, (o) => (o as { e164: string }).e164 === "+442079460018" && (o as { countries: string }).countries === "GB"], [{ phone: "0049 30 1234567" }, (o) => (o as { countryCode: string }).countryCode === "+49"]],
  }),
  mk({
    id: "px-to-rem", name: "px ⇄ rem / em Converter", summary: "Convert between px, rem, em, pt and % for a given base font size.", group: "design",
    in: [{ name: "value", kind: "number", value: 24 }, { name: "unit", kind: "choice", options: ["px", "rem", "em", "pt", "%"], value: "px" }, { name: "base", label: "Base font size (px)", kind: "number", value: 16 }],
    run: (i) => {
      const base = Number(i.base) || 16, v = Number(i.value), px = { px: v, rem: v * base, em: v * base, pt: (v * 4) / 3, "%": (v / 100) * base }[String(i.unit) as "px"];
      const r = (n: number) => +n.toFixed(4);
      return { px: `${r(px)}px`, rem: `${r(px / base)}rem`, em: `${r(px / base)}em`, pt: `${r(px * 0.75)}pt`, percent: `${r((px / base) * 100)}%` };
    },
    tests: [[{ value: 24 }, { px: "24px", rem: "1.5rem", em: "1.5em", pt: "18pt", percent: "150%" }], [{ value: 2, unit: "rem", base: 10 }, (o) => (o as { px: string }).px === "20px"]],
  }),
];
