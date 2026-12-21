// YAML 1.2 via the `yaml` library (anchors, merge keys, tags, multi-document streams), plus a yamllint-style linter.
import { UserError } from "@utopia/util/say";
import { parseAllDocuments, parseDocument, Scalar, stringify, type YAMLError } from "yaml";
import type { Json } from "./dataLib";

type Dup = (key: string, line: number, col: number) => void;

const fail = (e: YAMLError): never => { const [{ line, col }] = e.linePos ?? [{ line: 1, col: 1 }]; throw new UserError("YAML error at line {a0}, column {a1}: {a2}", { a0: line, a1: col, a2: e.message.split(" at line")[0] }); };

/** Every document in a YAML stream. `dup` collects duplicate keys instead of failing. */
export function parseYamlAll(src: string, dup?: Dup): Json[] {
  const s = String(src ?? "");
  return parseAllDocuments(s, { merge: true }).map((d) => {
    for (const e of [...d.errors]) {
      if (e.code !== "DUPLICATE_KEY" || !dup) return fail(e);
      const [{ line, col }] = e.linePos!, k = /^("[^"\n]*"|'[^'\n]*'|[^:\n]*?)\s*:/.exec(s.slice(e.pos[0]))?.[1] ?? "";
      dup(/^["']/.test(k) ? k.slice(1, -1) : k, line, col);
    }
    return d.errors.length ? null : (d.toJS() as Json);
  });
}

const quoted = (s: string) => Object.assign(new Scalar(s), { type: Scalar.QUOTE_DOUBLE });
/** Block-style YAML; YAML 1.1 booleans (yes/no/on/off) are quoted for older parsers. */
export const toYaml = (v: unknown, indent = 2): string =>
  stringify(v, (_k, x) => (typeof x === "string" && /^(yes|no|on|off)$/i.test(x) ? quoted(x) : x), { indent, lineWidth: 0, aliasDuplicateObjects: false }) ?? "null\n";

/** Re-indent a YAML document to `ind` spaces per level, keeping comments and block scalars. */
export function formatYaml(src: string, indent = 2): string {
  const doc = parseDocument(String(src ?? ""), { merge: true });
  if (doc.errors.length) fail(doc.errors[0]);
  return doc.toString({ indent, lineWidth: 0 });
}

const BLOCK_HEADER = /(^|[:\-]\s+)(&\S+\s+)?(![^\s]*\s+)?[|>][-+1-9]*\s*(#.*)?$/;

/** yamllint-style problems: "line:col  level  message  (rule)". */
export function lintYaml(src: string, relaxed = false): string {
  const text = String(src ?? ""), probs: [number, number, "error" | "warning", string, string][] = [];
  const add = (l: number, c: number, lvl: "error" | "warning", m: string, rule: string) => probs.push([l, c, relaxed && rule !== "syntax" && rule !== "key-duplicates" ? "warning" : lvl, m, rule]);
  try { parseYamlAll(text, (k, l, c) => add(l, c, "error", `duplication of key "${k}" in mapping`, "key-duplicates")); }
  catch (e) { const m = /line (\d+), column (\d+): (.*)/.exec((e as Error).message); add(m ? +m[1] : 1, m ? +m[2] : 1, "error", `syntax error: ${m ? m[3] : (e as Error).message}`, "syntax"); }
  const ls = text.replace(/\r\n?/g, "\n").split("\n"), max = relaxed ? 120 : 80;
  if (!relaxed && !/^\s*(#.*\n|%.*\n|\s*\n)*---/.test(text) && text.trim()) add(1, 1, "warning", 'missing document start "---"', "document-start");  // error-ok: a regex test or fixed label, not an error message
  let blank = 0, unit = 0, inBlock = -1;
  const levels = [0];
  ls.forEach((line, i) => {
    const n = i + 1, lead = line.length - line.trimStart().length, body = line.trim();
    if (i === ls.length - 1 && line === "") return;
    if (inBlock >= 0) { if (!body || lead > inBlock) { if (/[ \t]+$/.test(line) && body) add(n, line.trimEnd().length + 1, "error", "trailing spaces", "trailing-spaces"); return; } inBlock = -1; }
    if (/[ \t]+$/.test(line)) add(n, line.trimEnd().length + 1, "error", "trailing spaces", "trailing-spaces");
    if ([...line].length > max && !/^\s*\S+$/.test(line)) add(n, max + 1, relaxed ? "warning" : "error", `line too long (${[...line].length} > ${max} characters)`, "line-length");
    if (!body) { blank++; if (blank === 3) add(n, 1, "error", "too many blank lines (3 > 2)", "empty-lines"); return; }
    blank = 0;
    if (/^\t/.test(line.slice(0, lead + 1)) || /^ *\t/.test(line)) add(n, 1, "error", "found character '\\t' that cannot start any token", "indentation");
    const code = stripComment(line);
    if (!body.startsWith("#")) {
      while (levels.length > 1 && levels[levels.length - 1] > lead) levels.pop();
      const top = levels[levels.length - 1];
      if (lead > top) { if (!unit) unit = lead - top; else if (lead - top !== unit) add(n, lead + 1, "error", `wrong indentation: expected ${top + unit} but found ${lead}`, "indentation"); levels.push(lead); }
      const d = /^\s*((?:- +)+)\S/.exec(code);
      if (d) levels.push(lead + d[1].length);
    }
    const cm = line.slice(code.length);
    if (cm) {
      if (!/^#(\s|!|$)/.test(cm.trimStart()) && !relaxed) add(n, code.length + 2, "warning", "missing starting space in comment", "comments");  // error-ok: a regex test or fixed label, not an error message
      if (code.trim() && !/\s{2,}$/.test(code) && !relaxed) add(n, code.length + 1, "warning", "too few spaces before comment", "comments");
    }
    const hy = /^(\s*)-( {2,})\S/.exec(code);
    if (hy) add(n, hy[1].length + 2, "error", "too many spaces after hyphen", "hyphens");
    const kv = /^(\s*(?:- +)*)((?:"[^"]*"|'[^']*'|[^\s#'"{\[,][^#]*?))(\s*):( *)(\S?)/.exec(code);
    if (kv && /\S/.test(kv[2])) {
      if (kv[3] && !/^(<<|\?)$/.test(kv[2])) add(n, kv[1].length + kv[2].length + 1, "error", "too many spaces before colon", "colons");  // error-ok: a regex test or fixed label, not an error message
      if (kv[4].length > 1 && kv[5] && kv[5] !== "#") add(n, kv[1].length + kv[2].length + kv[3].length + 3, "error", "too many spaces after colon", "colons");
    }
    const val = /^(?:\s*(?:- +)*(?:[^\s#'"][^#]*?|"[^"]*"|'[^']*')\s*:\s+|\s*- +)(.+?)\s*$/.exec(code);
    if (val && !relaxed && /^(yes|no|on|off|y|n|Yes|No|YES|NO|On|Off|ON|OFF|True|TRUE|False|FALSE)$/.test(val[1])) add(n, code.lastIndexOf(val[1]) + 1, "warning", "truthy value should be one of [false, true]", "truthy");  // error-ok: a regex test or fixed label, not an error message
    for (const [re, what] of [[/\{( +)[^}]|[^{]( +)\}/, "braces"], [/\[( +)[^\]]|[^\[]( +)\]/, "brackets"]] as const) if (re.test(code.replace(/"[^"]*"|'[^']*'/g, '""'))) add(n, 1, "error", `too many spaces inside ${what}`, what);
    if (/,\S/.test(code.replace(/"[^"]*"|'[^']*'/g, '""')) && /[\[{]/.test(code)) add(n, 1, "error", "too few spaces after comma", "commas");
    if (BLOCK_HEADER.test(code.trimEnd())) inBlock = lead;
  });
  if (text && !text.endsWith("\n")) add(ls.length, ls[ls.length - 1].length + 1, "error", "no new line character at the end of file", "new-line-at-end-of-file");
  else if (/\n\n$/.test(text)) add(ls.length - 1, 1, "error", "too many blank lines at end of file", "empty-lines");
  probs.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return probs.length ? probs.map(([l, c, lvl, m, r]) => `${l}:${c}  ${lvl}  ${m}  (${r})`).join("\n") : "No problems found.";
}

/** Code part of a line, without a trailing comment (quote-aware). */
function stripComment(line: string) {
  let q = "";
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === q) q = ""; continue; }
    if ((c === '"' || c === "'") && (i === 0 || /[\s:\[{,\-]/.test(line[i - 1]))) q = c;
    else if (c === "#" && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i);
  }
  return line;
}
