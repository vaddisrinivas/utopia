import { file, tool, type Tool } from "./kit";
import { selectAll } from "css-select";
import { isTag, type AnyNode } from "domhandler";
import { parseDocument } from "htmlparser2";
import { withDefaults } from "./chef-a-f-lib";
import jsb from "js-beautify";
import * as csso from "csso";

// CSS formatting/minifying (js-beautify, csso), CSS selectors over HTML, and HTML/CSS previews.

/** js-beautify's CSS, shaped to one declaration per line with a closing semicolon. */
export const beautify = (css: string, indent = "  ") =>
  jsb.css(css, { indent_size: indent.length, indent_with_tabs: indent === "\t", selector_separator_newline: false, space_around_combinator: true }).replace(/([^;{}\s/])(\n\s*})/g, "$1;$2");
// csso with structure kept (no rule merging); "important" comments survive on request.
export const minify = (css: string, keepImportant = true) => csso.minify(css, { restructure: false, comments: keepImportant ? "exclamation" : false }).css.replace(/\*\/\n/g, "*/");

// ---- CSS selector matching over htmlparser2's tree; matches come back as their source text
/** Source end of a node; an implicitly closed element ends where its last child does. */
const endOf = (html: string, n: AnyNode): number => {
  const raw = html.slice(n.startIndex!, n.endIndex! + 1);
  if (!isTag(n) || /\/>$/.test(raw) || new RegExp(`</${n.name}\\s*>$`, "i").test(raw) || raw.indexOf(">") === raw.length - 1) return n.endIndex! + 1;
  return n.lastChild ? endOf(html, n.lastChild) : n.startIndex! + raw.indexOf(">") + 1;
};
export function select(html: string, sel: string) {
  return selectAll(sel, parseDocument(html, { withStartIndices: true, withEndIndices: true })).map((e) => html.slice(e.startIndex!, endOf(html, e)));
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
