 
import { type Tool } from "./kit";
import { mk } from "./chef-g-p-lib";
import { parse as acorn } from "acorn";
import jsBeautify from "js-beautify";
import { minify } from "terser";
import { runJs } from "./chef-g-p-jsrun";

// JavaScript (and C-like code) tools: js-beautify, terser, acorn (ESTree), and a sandboxed playground.

const IND: Record<string, string> = { "2 spaces": "  ", "4 spaces": "    ", Tab: "\t" };
const beautify = (code: unknown, indent: unknown) => jsBeautify.js(String(code ?? ""), { indent_size: IND[String(indent)].length, indent_char: IND[String(indent)][0] });
const parse = (src: string, sourceType: "script" | "module" = "script") => acorn(src, { ecmaVersion: "latest", sourceType, allowHashBang: true });
const strip = (n: any): any => (Array.isArray(n) ? n.map(strip) : n && typeof n === "object" && !(n instanceof RegExp) ? Object.fromEntries(Object.entries(n).filter(([k]) => k !== "start" && k !== "end").map(([k, v]) => [k, strip(v)])) : n);

const DEMO = `class Counter {\n  #count = 0;\n  inc(by = 1) { this.#count += by; return this; }\n  get value() { return this.#count; }\n}\nconst c = new Counter().inc().inc(5);\nconsole.log("count:", c.value);\nconst wait = (ms) => new Promise((r) => setTimeout(r, ms));\nawait wait(100);\nconsole.log([1, 2, 3].map((x) => x * x), { done: true });`;

export const tools: Tool[] = [
  mk({
    id: "generic-code-beautify", name: "Generic Code Beautify", summary: "Re-indent and space out brace-based code (C, Java, C#, Go, PHP, CSS…) that has been squashed onto one line.", group: "dev",
    in: [{ name: "code", kind: "long" }, { name: "indent", kind: "choice", options: ["2 spaces", "4 spaces", "Tab"], value: "4 spaces" }],
    run: (i) => beautify(i.code, i.indent),
    tests: [
      [{ code: 'int main(){printf("hi; {there}");for(int i=0;i<3;i++){x+=i;}return 0;}' }, 'int main() {\n    printf("hi; {there}");\n    for (int i = 0; i < 3; i++) {\n        x += i;\n    }\n    return 0;\n}'],
      [{ code: "#include <stdio.h>\nstruct P{int x;int y;};", indent: "2 spaces" }, "#include <stdio.h>\n\nstruct P {\n  int x;\n  int y;\n};"],
    ],
  }),
  mk({
    id: "java-script-beautify", name: "JavaScript Beautify", summary: "Re-indent and space out JavaScript; line breaks that end statements are kept, so code without semicolons stays correct.", group: "dev",
    in: [{ name: "code", kind: "long" }, { name: "indent", kind: "choice", options: ["2 spaces", "4 spaces", "Tab"], value: "2 spaces" }],
    run: (i) => beautify(i.code, i.indent),
    tests: [
      [{ code: "function f(a,b){if(a>b){return a}else{return b}}const o={a:1,b:[1,2],c:{d:-2}};" }, "function f(a, b) {\n  if (a > b) {\n    return a\n  } else {\n    return b\n  }\n}\nconst o = {\n  a: 1,\n  b: [1, 2],\n  c: {\n    d: -2\n  }\n};"],
      [{ code: "switch(x){case 1:y++;break;default:z=a?b:c}" }, "switch (x) {\n  case 1:\n    y++;\n    break;\n  default:\n    z = a ? b : c\n}"],
      [{ code: "let a = 1\nlet b = a\n++b\nconst s = `x${a+1}y`, r = /re/g.test(s) // note\n" }, (o) => { const s = String(o); return JSON.stringify(strip(parse(s))) === JSON.stringify(strip(parse("let a = 1\nlet b = a\n++b\nconst s = `x${a+1}y`, r = /re/g.test(s)"))) && s.includes("// note"); }],
    ],
  }),
  mk({
    id: "java-script-minify", name: "JavaScript Minify", summary: "Shrink JavaScript by removing comments and whitespace (semicolons are added where line breaks ended statements).", group: "dev",
    in: [{ name: "code", kind: "long" }],
    run: async (i) => (await minify(String(i.code ?? ""), { compress: false, mangle: false })).code ?? "",
    tests: [
      [{ code: "// greet\nfunction greet(name) {\n  /* say hi */\n  return 'Hello, ' + name + '!'\n}\nconst x = a + +b, y = c - -d\nlet z = x\n++y\n" }, "function greet(name){return\"Hello, \"+name+\"!\"}const x=a+ +b,y=c- -d;let z=x;++y;"],
      [{ code: "const n = 1 .toString(), r = a / /re/.exec(s)[0], t = `a ${ b } c`\nreturn_ = x in y" }, "const n=1..toString(),r=a/ /re/.exec(s)[0],t=`a ${b} c`;return_=x in y;"],
    ],
  }),
  mk({
    id: "java-script-parser", name: "JavaScript Parser", summary: "Parse JavaScript (ES2022) into an ESTree syntax tree as JSON.", group: "dev",
    in: [{ name: "code", kind: "long" }, { name: "sourceType", label: "Source type", kind: "choice", options: ["script", "module"], value: "script" }, { name: "locations", label: "Include start/end offsets", kind: "bool", value: false }],
    run: (i) => { const ast = parse(String(i.code ?? ""), i.sourceType === "module" ? "module" : "script"); return JSON.stringify(i.locations ? ast : strip(ast), (_, v) => (typeof v === "bigint" ? v.toString() : v instanceof RegExp ? {} : v), 2); },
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
