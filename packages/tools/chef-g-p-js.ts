import { type Tool } from "./kit";
import { mk } from "./chef-g-p-lib";
import { parse, strip, tokenize, type Tok } from "./chef-g-p-jsparse";
import { runJs } from "./chef-g-p-jsrun";

// JavaScript (and C-like code) tools: beautify, minify, parse to ESTree, and a sandboxed playground.

const SPACE_PAREN = new Set(["if", "for", "while", "switch", "catch", "with", "return", "typeof", "await", "yield", "function", "else", "do", "in", "of", "new", "delete", "void", "throw", "case", "instanceof", "foreach", "using", "lock", "elif", "and", "or", "not", "async"]);
const WORDY = (t: Tok) => t.type !== "punc" && t.type !== "comment";
const tmplText = (t: Tok) => (t.head ? "`" : "}") + t.value + (t.tail ? "`" : "${");

/** Re-indent and re-space code by tokens. Original line breaks are kept wherever a statement could end (so ASI code keeps its meaning). */
export function beautify(src: string, generic = false, unit = "  "): string {
  const toks = tokenize(src, { comments: true, generic }).filter((t) => t.type !== "eof");
  const lines: string[] = [];
  type Ctx = { ch: string; block: boolean; caseBody?: boolean; ternary: number };
  const stack: Ctx[] = [{ ch: "{", block: true, ternary: 0 }];
  const top = () => stack[stack.length - 1];
  let cur = "", level = 0, prev: Tok | undefined, prevUnary = false, declPending = false, contIndent = false;
  const nl = () => { if (cur.trim()) lines.push(cur.replace(/\s+$/, "")); cur = ""; };
  const write = (s: string, space: boolean) => {
    if (!cur) { cur = unit.repeat(level + (top().caseBody ? 1 : 0) + (contIndent ? 1 : 0)) + s; contIndent = false; }
    else cur += (space ? " " : "") + s;
  };
  const isOp = (t?: Tok) => !!t && t.type === "punc" && !["(", ")", "[", "]", "{", "}", ";", ","].includes(t.value);
  const endsValue = (t?: Tok) => !!t && (WORDY(t) && !(t.type === "name" && SPACE_PAREN.has(t.value) && t.value !== "this") ? !(t.type === "tmpl" && !t.tail) : [")", "]", "}"].includes(t.value) || ((t.value === "++" || t.value === "--") && !prevUnary));
  const spaceBefore = (t: Tok): boolean => {
    if (!prev || !cur.trim()) return false;
    const v = t.value, p = prev.value;
    if (prev.type === "tmpl" && !prev.tail) return false;
    if (t.type === "tmpl" && !t.head) return false;
    if (t.type === "punc" && [")", "]", ",", ";", ".", "?."].includes(v)) return false;
    if (prev.type === "punc" && ["(", "[", ".", "?.", "...", "!", "~"].includes(p)) return false;
    if (prevUnary) return false;
    if (v === "(") return !(prev.type === "name" && !SPACE_PAREN.has(p)) && !(prev.type === "punc" && [")", "]"].includes(p)) && prev.type !== "tmpl" && prev.type !== "private";
    if (v === "[") return !endsValue(prev);
    if ((v === "++" || v === "--") && endsValue(prev)) return false;
    if (v === ":" && !top().ternary) return false;
    return true;
  };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i], v = t.value, next = toks[i + 1];
    const breaks = prev ? (src.slice(prev.end, t.start).match(/\n/g)?.length ?? 0) : 0;
    if (top().block && prev && breaks && !["{", ";", ","].includes(prev.value) && !(t.type === "punc" && t.value === "}")) {
      if (breaks >= 2 && cur.trim()) { nl(); lines.push(""); } else nl();
      if (isOp(prev) || (t.type === "punc" && (isOp(t) && !["++", "--", "!", "~"].includes(v)))) contIndent = true;
    } else if (top().block && breaks >= 2 && !cur.trim() && lines.length && lines[lines.length - 1] !== "" && prev?.value !== "{") lines.push("");
    const unary = t.type === "punc" && ["+", "-", "!", "~", "++", "--", "..."].includes(v) && (["!", "~", "..."].includes(v) || !endsValue(prev));
    if (t.type === "comment") {
      if (t.nl && cur.trim()) nl();
      write(v, true);
      if (v.startsWith("//") || v.startsWith("#") || next?.nl) nl();
      continue;
    }
    if (t.type === "tmpl") { write(tmplText(t), spaceBefore(t)); prev = t; prevUnary = false; continue; }
    if (t.type === "name" && (v === "class" || v === "function" || v === "interface" || v === "struct" || v === "enum" || v === "namespace")) declPending = true;
    if (t.type === "punc") switch (v) {
      case "{": {
        const block = !prev || generic || declPending || [")", "=>", ";", "{", "}"].includes(prev.value) || (prev.type === "name" && ["else", "try", "finally", "do", "static"].includes(prev.value)) || (prev.value === ":" && !top().ternary && top().block);
        declPending = false;
        write("{", spaceBefore(t) && !!prev && !["(", "["].includes(prev.value));
        if (next?.value === "}" && next.type === "punc") { cur += "}"; i++; prev = next; prevUnary = false; if (block && toks[i + 1] && !["else", "catch", "finally", "while", ")", ",", ";", "."].includes(toks[i + 1].value)) nl(); continue; }
        stack.push({ ch: "{", block, ternary: 0 });
        level++; nl(); prev = t; prevUnary = false;
        continue;
      }
      case "}": {
        const c = stack.length > 1 ? stack.pop()! : top();
        level = Math.max(0, level - 1); nl(); write("}", false);
        prev = t; prevUnary = false;
        if (next && !(next.type === "punc" && [")", "]", ",", ";", ".", "?.", "("].includes(next.value)) && !(next.type === "name" && ["else", "catch", "finally", "while"].includes(next.value)) && next.type !== "tmpl" && (c.block || next.nl)) nl();
        continue;
      }
      case "(": case "[": write(v, spaceBefore(t)); stack.push({ ch: v, block: false, ternary: 0 }); prev = t; prevUnary = false; continue;
      case ")": case "]": if (stack.length > 1 && top().ch !== "{") stack.pop(); write(v, false); prev = t; prevUnary = false; continue;
      case ";": write(";", false); prev = t; prevUnary = false; if (top().ch !== "(" && !(next?.type === "comment" && !next.nl)) nl(); continue;
      case ",": write(",", false); prev = t; prevUnary = false; if (top().ch === "{" && !generic) nl(); continue;
      case "?": top().ternary++; break;
      case ":":
        if (top().ternary) { top().ternary--; write(":", true); prev = t; prevUnary = false; continue; }
        if (top().block) {
          write(":", false); prev = t; prevUnary = false;
          if (/^\s*(case\b|default\b)/.test(cur) && stack.length > 1) { nl(); top().caseBody = true; }
          continue;
        }
        break;
    }
    if (t.type === "name" && (v === "case" || v === "default") && top().caseBody && top().block && (!prev || [";", "{", "}", ":"].includes(prev.value) || !cur.trim())) { nl(); top().caseBody = false; }
    write(v, spaceBefore(t));
    prev = t; prevUnary = unary;
  }
  nl();
  return lines.join("\n").replace(/\n{3,}/g, "\n\n");
}

/** Remove comments and whitespace; semicolons go where the parser inserted them automatically. */
export function minify(src: string): string {
  const asi = new Set(parse(src, /\b(import|export)\b/.test(src) ? "module" : "script").asi ?? []);
  const toks = tokenize(src).filter((t) => t.type !== "eof");
  let out = "", prev: Tok | undefined, semi = false;
  for (const t of toks) {
    const text = t.type === "tmpl" ? tmplText(t) : t.value;
    if (semi && text !== "}") { out += ";"; prev = undefined; }
    semi = asi.has(t.end);
    if (prev) {
      const a = prev.type === "tmpl" ? tmplText(prev) : prev.value;
      const merge = /[\w$\\]$/.test(a) && /^[\w$\\]/.test(text);
      const glue = prev.type === "punc" && t.type === "punc" && tokenize(a + text)[0].value !== a;
      const dot = prev.type === "num" && /^\d+$/.test(a) && text[0] === ".";
      const slash = a.endsWith("/") && text.startsWith("/");
      const html = (a.endsWith("<") && text.startsWith("!--")) || (a.endsWith("-") && text.startsWith("->"));
      if (merge || glue || dot || slash || html) out += " ";
    }
    out += text;
    prev = t;
  }
  return out;
}

const DEMO = `class Counter {\n  #count = 0;\n  inc(by = 1) { this.#count += by; return this; }\n  get value() { return this.#count; }\n}\nconst c = new Counter().inc().inc(5);\nconsole.log("count:", c.value);\nconst wait = (ms) => new Promise((r) => setTimeout(r, ms));\nawait wait(100);\nconsole.log([1, 2, 3].map((x) => x * x), { done: true });`;

export const tools: Tool[] = [
  mk({
    id: "generic-code-beautify", name: "Generic Code Beautify", summary: "Re-indent and space out brace-based code (C, Java, C#, Go, PHP, CSS…) that has been squashed onto one line.", group: "dev",
    in: [{ name: "code", kind: "long" }, { name: "indent", kind: "choice", options: ["2 spaces", "4 spaces", "Tab"], value: "4 spaces" }],
    run: (i) => beautify(String(i.code ?? ""), true, ({ "2 spaces": "  ", "4 spaces": "    ", Tab: "\t" } as Record<string, string>)[String(i.indent)]),
    tests: [
      [{ code: 'int main(){printf("hi; {there}");for(int i=0;i<3;i++){x+=i;}return 0;}' }, 'int main() {\n    printf("hi; {there}");\n    for (int i = 0; i < 3; i++) {\n        x += i;\n    }\n    return 0;\n}'],
      [{ code: "#include <stdio.h>\nstruct P{int x;int y;};", indent: "2 spaces" }, "#include <stdio.h>\nstruct P {\n  int x;\n  int y;\n};"],
    ],
  }),
  mk({
    id: "java-script-beautify", name: "JavaScript Beautify", summary: "Re-indent and space out JavaScript; line breaks that end statements are kept, so code without semicolons stays correct.", group: "dev",
    in: [{ name: "code", kind: "long" }, { name: "indent", kind: "choice", options: ["2 spaces", "4 spaces", "Tab"], value: "2 spaces" }],
    run: (i) => beautify(String(i.code ?? ""), false, ({ "2 spaces": "  ", "4 spaces": "    ", Tab: "\t" } as Record<string, string>)[String(i.indent)]),
    tests: [
      [{ code: "function f(a,b){if(a>b){return a}else{return b}}const o={a:1,b:[1,2],c:{d:-2}};" }, "function f(a, b) {\n  if (a > b) {\n    return a\n  } else {\n    return b\n  }\n}\nconst o = {\n  a: 1,\n  b: [1, 2],\n  c: {\n    d: -2\n  }\n};"],
      [{ code: "switch(x){case 1:y++;break;default:z=a?b:c}" }, "switch (x) {\n  case 1:\n    y++;\n    break;\n  default:\n    z = a ? b : c\n}"],
      [{ code: "let a = 1\nlet b = a\n++b\nconst s = `x${a+1}y`, r = /re/g.test(s) // note\n" }, (o) => { const s = String(o); return JSON.stringify(strip(parse(s))) === JSON.stringify(strip(parse("let a = 1\nlet b = a\n++b\nconst s = `x${a+1}y`, r = /re/g.test(s)"))) && s.includes("// note"); }],
    ],
  }),
  mk({
    id: "java-script-minify", name: "JavaScript Minify", summary: "Shrink JavaScript by removing comments and whitespace (semicolons are added where line breaks ended statements).", group: "dev",
    in: [{ name: "code", kind: "long" }],
    run: (i) => minify(String(i.code ?? "")),
    tests: [
      [{ code: "// greet\nfunction greet(name) {\n  /* say hi */\n  return 'Hello, ' + name + '!'\n}\nconst x = a + +b, y = c - -d\nlet z = x\n++y\n" }, "function greet(name){return'Hello, '+name+'!'}const x=a+ +b,y=c- -d;let z=x;++y"],
      [{ code: "const n = 1 .toString(), r = a / /re/.exec(s)[0], t = `a ${ b } c`\nreturn_ = x in y" }, "const n=1 .toString(),r=a/ /re/.exec(s)[0],t=`a ${b} c`;return_=x in y"],
    ],
  }),
  mk({
    id: "java-script-parser", name: "JavaScript Parser", summary: "Parse JavaScript (ES2022) into an ESTree syntax tree as JSON.", group: "dev",
    in: [{ name: "code", kind: "long" }, { name: "sourceType", label: "Source type", kind: "choice", options: ["script", "module"], value: "script" }, { name: "locations", label: "Include start/end offsets", kind: "bool", value: false }],
    run: (i) => { const ast = parse(String(i.code ?? ""), i.sourceType === "module" ? "module" : "script"); delete ast.asi; return JSON.stringify(i.locations ? ast : strip(ast), (_, v) => (typeof v === "bigint" ? v.toString() : v instanceof RegExp ? {} : v), 2); },
    tests: [
      [{ code: "x = 1" }, '{\n  "type": "Program",\n  "body": [\n    {\n      "type": "ExpressionStatement",\n      "expression": {\n        "type": "AssignmentExpression",\n        "operator": "=",\n        "left": {\n          "type": "Identifier",\n          "name": "x"\n        },\n        "right": {\n          "type": "Literal",\n          "value": 1,\n          "raw": "1"\n        }\n      }\n    }\n  ],\n  "sourceType": "script"\n}'],
      [{ code: "export const f = async (a, {b} = {}) => a?.[b] ?? 0n", sourceType: "module", locations: true }, (o) => { const t = JSON.parse(String(o)); const d = t.body[0].declaration.declarations[0]; return t.end === 52 && d.init.type === "ArrowFunctionExpression" && d.init.async && d.init.params[1].type === "AssignmentPattern" && d.init.body.type === "LogicalExpression" && d.init.body.left.type === "ChainExpression" && d.init.body.right.bigint === "0"; }],
    ],
  }),
  mk({
    id: "javascript-playground", name: "JavaScript Playground", summary: "Run JavaScript in a sandbox on your device and see the console output: classes, async/await, timers and more.", group: "dev",
    in: [{ name: "code", kind: "long", value: DEMO }],
    run: async (i) => { const r = await runJs(String(i.code ?? "")); return [...r.output, ...(r.value !== undefined ? [`⇒ ${r.value}`] : [])].join("\n") || "(no output)"; },
    tests: [
      [{}, 'count: 6\n[ 1, 4, 9 ] { done: true }'],
      [{ code: "setTimeout(() => console.log('later'), 50); Promise.resolve().then(() => console.log('micro')); console.log('now'); [1, 2].map(x => x * 10)" }, "now\nmicro\nlater\n⇒ [ 10, 20 ]"],
      [{ code: "let n = 0; while (true) n++" }, "Execution stopped: too many steps (is there an infinite loop?)"],
      [{ code: "function f() { return g() } f()" }, "Uncaught ReferenceError: g is not defined"],
    ],
  }),
];
