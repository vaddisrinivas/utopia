import { file, tool, type Tool } from "./kit";
import { withDefaults } from "./chef-a-f-lib";

// CSS formatting/minifying, a tiny HTML parser with CSS selectors, and HTML/CSS previews.

type CssTok = { t: "{" | "}" | ";" | "c" | "s"; v: string };
/** Split CSS into braces, semicolons, comments and text runs (strings and parentheses kept whole). */
function cssTokens(css: string) {
  const out: CssTok[] = [];
  let buf = "", paren = 0;
  const flush = () => { if (buf) out.push({ t: "s", v: buf }); buf = ""; };
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (c === "/" && css[i + 1] === "*") { const e = css.indexOf("*/", i + 2), end = e < 0 ? css.length : e + 2; flush(); out.push({ t: "c", v: css.slice(i, end) }); i = end - 1; }
    else if (c === "\"" || c === "'") { let j = i + 1; while (j < css.length && css[j] !== c) j += css[j] === "\\" ? 2 : 1; buf += css.slice(i, j + 1); i = j; }
    else if (c === "(") (paren++, (buf += c));
    else if (c === ")") (paren--, (buf += c));
    else if (paren <= 0 && (c === "{" || c === "}" || c === ";")) { flush(); out.push({ t: c, v: c }); }
    else buf += c;
  }
  flush();
  return out;
}
const squash = (s: string) => s.replace(/("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|\s+/g, (m, q) => q ?? " ").trim(); // strings keep their spaces
const decl = (s: string, min: boolean) => { const t = squash(s), m = t.match(/^(-?[\w-]+|\$[\w-]+|--[\w-]+)\s*:\s*([\s\S]*)$/); return m ? `${m[1]}:${min ? "" : " "}${m[2]}` : t; };
const selector = (s: string, min: boolean) => (min ? squash(s).replace(/\s*([,>~+])\s*/g, "$1") : squash(s).replace(/\s*,\s*/g, ", ").replace(/\s*([>~+])\s*/g, " $1 "));

export function beautify(css: string, indent = "  ") {
  let o = "", depth = 0, buf = "";
  const pad = () => indent.repeat(Math.max(0, depth));
  for (const k of cssTokens(css)) {
    if (k.t === "s") buf += k.v;
    else if (k.t === "c") { if (squash(buf)) (o += pad() + decl(buf, false) + "\n"), (buf = ""); o += pad() + k.v.trim() + "\n"; }
    else if (k.t === "{") { o += pad() + selector(buf, false) + " {\n"; depth++; buf = ""; }
    else if (k.t === ";") { if (squash(buf)) o += pad() + decl(buf, false) + ";\n"; buf = ""; }
    else { if (squash(buf)) o += pad() + decl(buf, false) + ";\n"; buf = ""; depth--; o += pad() + "}\n" + (depth === 0 ? "\n" : ""); }
  }
  if (squash(buf)) o += squash(buf);
  return o.trim();
}
export function minify(css: string, keepImportant = true) {
  const parts: string[] = [];
  let buf = "";
  for (const k of cssTokens(css)) {
    if (k.t === "s") buf += k.v;
    else if (k.t === "c") { if (keepImportant && k.v.startsWith("/*!")) parts.push(k.v); }
    else if (k.t === "{") { parts.push(selector(buf, true) + "{"); buf = ""; }
    else { if (squash(buf)) parts.push(decl(buf, true) + (k.t === ";" ? ";" : "")); buf = ""; if (k.t === "}") { if (parts[parts.length - 1]?.endsWith(";")) parts[parts.length - 1] = parts[parts.length - 1].slice(0, -1); parts.push("}"); } }
  }
  if (squash(buf)) parts.push(squash(buf));
  return parts.join("");
}

// ---- minimal HTML tree + CSS selector matching
type El = { tag: string; attrs: Record<string, string>; kids: El[]; parent?: El; start: number; end: number };
const AUTO_CLOSE = new Set(["li", "p", "option", "tr", "td", "th", "dt", "dd"]); // an open one of these ends when the next starts
const VOID = new Set("area base br col embed hr img input link meta param source track wbr".split(" "));
function parseHtml(html: string): El {
  const root: El = { tag: "#root", attrs: {}, kids: [], start: 0, end: html.length };
  let cur = root;
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<![^>]*>|<\/([a-zA-Z][\w:-]*)\s*>|<([a-zA-Z][\w:-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>/g;
  for (let m: RegExpExecArray | null; (m = re.exec(html)); ) {
    if (m[1]) {
      const t = m[1].toLowerCase();
      let e: El | undefined = cur;
      while (e && e.tag !== t) e = e.parent;
      if (e && e !== root) { for (let x: El | undefined = cur; x && x !== e.parent; x = x.parent) if (x.end < 0) x.end = m.index; e.end = re.lastIndex; cur = e.parent!; }
    } else if (m[2]) {
      const tag = m[2].toLowerCase(), attrs: Record<string, string> = {};
      if (AUTO_CLOSE.has(tag) && (cur.tag === tag || (/^t[dh]$/.test(tag) && /^t[dh]$/.test(cur.tag)))) { cur.end = m.index; cur = cur.parent!; }
      for (const a of m[3].matchAll(/([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) attrs[a[1].toLowerCase()] = a[2] ?? a[3] ?? a[4] ?? "";
      const el: El = { tag, attrs, kids: [], parent: cur, start: m.index, end: -1 };
      cur.kids.push(el);
      if (VOID.has(tag) || m[4]) el.end = re.lastIndex;
      else if (tag === "script" || tag === "style" || tag === "textarea" || tag === "title") {
        const close = html.toLowerCase().indexOf(`</${tag}`, re.lastIndex), stop = close < 0 ? html.length : html.indexOf(">", close) + 1;
        el.end = stop; re.lastIndex = stop;
      } else cur = el;
    }
  }
  for (let x: El | undefined = cur; x && x !== root; x = x.parent) if (x.end < 0) x.end = html.length;
  return root;
}
type Compound = { tag?: string; id?: string; classes: string[]; attrs: [string, string, string?][]; pseudo: [string, string?][] };
function parseSelector(sel: string) {
  return sel.split(",").map((part) => {
    const steps: { comb: string; c: Compound }[] = [];
    const toks = part.trim().replace(/\s*([>+~])\s*/g, " $1 ").split(/\s+/).filter(Boolean);
    let comb = " ";
    for (const t of toks) {
      if (">+~".includes(t)) { comb = t; continue; }
      const c: Compound = { classes: [], attrs: [], pseudo: [] };
      for (const m of t.matchAll(/(^[\w-]+|^\*)|#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:([~^$*|]?=)["']?([^"'\]]*)["']?)?\]|:([\w-]+)(?:\(([^)]*)\))?/g)) {
        if (m[1]) c.tag = m[1] === "*" ? undefined : m[1].toLowerCase();
        else if (m[2]) c.id = m[2];
        else if (m[3]) c.classes.push(m[3]);
        else if (m[4]) c.attrs.push([m[4].toLowerCase(), m[5] ?? "", m[6]]);
        else if (m[7]) c.pseudo.push([m[7], m[8]]);
      }
      steps.push({ comb, c });
      comb = " ";
    }
    return steps;
  });
}
function matches(e: El, c: Compound) {
  if (c.tag && e.tag !== c.tag) return false;
  if (c.id && e.attrs.id !== c.id) return false;
  const cls = (e.attrs.class ?? "").split(/\s+/);
  if (c.classes.some((x) => !cls.includes(x))) return false;
  for (const [n, op, v = ""] of c.attrs) {
    const a = e.attrs[n];
    if (a === undefined) return false;
    if ((op === "=" && a !== v) || (op === "~=" && !a.split(/\s+/).includes(v)) || (op === "^=" && !a.startsWith(v)) || (op === "$=" && !a.endsWith(v)) || (op === "*=" && !a.includes(v)) || (op === "|=" && a !== v && !a.startsWith(v + "-"))) return false;
  }
  const sibs = e.parent?.kids ?? [e], k = sibs.indexOf(e);
  for (const [p, arg] of c.pseudo) {
    if (p === "first-child" && k !== 0) return false;
    if (p === "last-child" && k !== sibs.length - 1) return false;
    if (p === "only-child" && sibs.length !== 1) return false;
    if (p === "empty" && e.kids.length) return false;
    if (p === "nth-child") {
      const a = String(arg ?? "").replace(/\s/g, "").toLowerCase(), n = k + 1;
      const m = a === "odd" ? [2, 1] : a === "even" ? [2, 0] : a.includes("n") ? [Number(a.split("n")[0].replace(/^(-?)$/, "$11")) || 0, Number(a.split("n")[1] || 0)] : [0, Number(a)];
      if (m[0] === 0 ? n !== m[1] : (n - m[1]) / m[0] < 0 || (n - m[1]) % m[0] !== 0) return false;
    }
    if (p === "not" && parseSelector(arg ?? "").some((s) => s.length === 1 && matches(e, s[0].c))) return false;
  }
  return true;
}
function matchesSteps(e: El, steps: { comb: string; c: Compound }[], i: number): boolean {
  if (!matches(e, steps[i].c)) return false;
  if (i === 0) return true;
  const comb = steps[i].comb, sibs = e.parent?.kids ?? [], k = sibs.indexOf(e);
  if (comb === ">") return !!e.parent && e.parent.tag !== "#root" && matchesSteps(e.parent, steps, i - 1);
  if (comb === "+") return k > 0 && matchesSteps(sibs[k - 1], steps, i - 1);
  if (comb === "~") return sibs.slice(0, k).some((s) => matchesSteps(s, steps, i - 1));
  for (let p = e.parent; p && p.tag !== "#root"; p = p.parent) if (matchesSteps(p, steps, i - 1)) return true;
  return false;
}
export function select(html: string, sel: string) {
  const root = parseHtml(html), groups = parseSelector(sel), found: El[] = [];
  const walk = (e: El) => { for (const k of e.kids) { if (groups.some((g) => g.length && matchesSteps(k, g, g.length - 1))) found.push(k); walk(k); } };
  walk(root);
  return found.map((e) => html.slice(e.start, e.end));
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export const tools: Tool[] = ([
  ...(["css-formatter", "cssbeautify"] as const).map((id) => tool({
    id, name: id === "cssbeautify" ? "CSS Beautify" : "CSS Formatter", group: "dev", summary: "Indent and tidy CSS: one declaration per line, spaced selectors.",
    in: [{ name: "input", kind: "long", label: "CSS" }, { name: "indent", kind: "choice", options: ["2 spaces", "4 spaces", "Tab"], value: "2 spaces" }],
    run: (i) => beautify(String(i.input ?? ""), i.indent === "Tab" ? "\t" : i.indent === "4 spaces" ? "    " : "  "),
    tests: [
      [{ input: "a{color:red;background:url(\"a;b.png\")}b,c>d{margin:0}" }, "a {\n  color: red;\n  background: url(\"a;b.png\");\n}\n\nb, c > d {\n  margin: 0;\n}"],
      [{ input: "@media (max-width:600px){.x{display:none}}/* end */", indent: "4 spaces" }, "@media (max-width:600px) {\n    .x {\n        display: none;\n    }\n}\n\n/* end */"],
    ],
  })),
  ...(["css-minifier", "cssminify"] as const).map((id) => tool({
    id, name: id === "cssminify" ? "CSS Minify" : "CSS Minifier", group: "dev", summary: "Shrink CSS: drop comments, whitespace and final semicolons.",
    in: [{ name: "input", kind: "long", label: "CSS" }, { name: "keep", label: "Keep /*! important */ comments", kind: "bool", value: true }],
    run: (i) => minify(String(i.input ?? ""), i.keep !== false),
    tests: [
      [{ input: "a {\n  color : red ;\n  width: calc(100% - 2px);\n}\n/* note */\nb > c,\nd { margin: 0 auto; }" }, "a{color:red;width:calc(100% - 2px)}b>c,d{margin:0 auto}"],
      [{ input: "/*! keep */ p:hover { content: \"a  ;  b\" }", keep: true }, "/*! keep */p:hover{content:\"a  ;  b\"}"],
    ],
  })),
  tool({
    id: "cssselector", name: "CSS Selector", group: "dev", summary: "Pull the elements matching a CSS selector out of HTML.",
    in: [{ name: "input", kind: "long", label: "HTML" }, { name: "selector", value: "a" }, { name: "delimiter", kind: "choice", options: ["Line feed", "Comma", "Space"], value: "Line feed" }],
    run: (i) => select(String(i.input ?? ""), String(i.selector ?? "*")).join({ Comma: ",", Space: " " }[String(i.delimiter)] ?? "\n"),
    tests: [
      [{ input: "<div id=main><p class=\"x y\">One</p><p>Two<br></p><ul><li>a</li><li class=y>b</li></ul></div><p class=y>Out</p>", selector: "#main .y" }, "<p class=\"x y\">One</p>\n<li class=y>b</li>"],
      [{ input: "<ul><li>1<li>2<li>3</ul><a href=\"https://x.org/a\">x</a><a href=/b>y</a>", selector: "li:nth-child(odd), a[href^=https]" }, "<li>1\n<li>3\n<a href=\"https://x.org/a\">x</a>"],
      [{ input: "<div><span>a</span><b>c</b><span>d</span></div>", selector: "span + b, b ~ span, div > b", delimiter: "Comma" }, "<b>c</b>,<span>d</span>"],
    ],
  }),
  tool({
    id: "css-playground", name: "CSS Playground", group: "design", summary: "Combine HTML and CSS into a standalone page you can open and share.",
    in: [{ name: "html", kind: "long", label: "HTML", value: "<h1>Hello</h1>" }, { name: "css", kind: "long", label: "CSS", value: "h1 { color: tomato; }" }, { name: "title", value: "Playground" }],
    run: (i) => file("playground.html", `<!DOCTYPE html>\n<html>\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${esc(String(i.title ?? "Playground"))}</title>\n<style>\n${beautify(String(i.css ?? ""))}\n</style>\n</head>\n<body>\n${i.html ?? ""}\n</body>\n</html>\n`, "text/html"),
    tests: [
      [{ html: "<p>Hi</p>", css: "p{color:red}", title: "T" }, file("playground.html", "<!DOCTYPE html>\n<html>\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>T</title>\n<style>\np {\n  color: red;\n}\n</style>\n</head>\n<body>\n<p>Hi</p>\n</body>\n</html>\n", "text/html")],
      [{ html: "", css: "", title: "<x>" }, (o) => new TextDecoder().decode((o as { data: Uint8Array }).data).includes("<title>&lt;x&gt;</title>")],
    ],
  }),
] as Tool[]).map(withDefaults);
