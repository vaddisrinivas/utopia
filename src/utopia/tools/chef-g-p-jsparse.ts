/* eslint-disable @typescript-eslint/no-explicit-any */
// A JavaScript tokenizer and ESTree parser (ES2022 scripts and modules), written for the beautifier, minifier, parser and playground tools.

export type Tok = { type: "name" | "num" | "bigint" | "str" | "tmpl" | "regex" | "punc" | "private" | "comment" | "eof"; value: string; start: number; end: number; nl: boolean; cooked?: string | null; tail?: boolean; head?: boolean; flags?: string };
export type Node = { type: string; start: number; end: number; [k: string]: any };

const REGEX_AFTER = new Set(["return", "typeof", "instanceof", "in", "of", "new", "delete", "void", "throw", "case", "do", "else", "yield", "await", "extends"]);
const PUNCS = [">>>=", "...", "===", "!==", "**=", "<<=", ">>=", ">>>", "&&=", "||=", "??=", "=>", "==", "!=", "<=", ">=", "&&", "||", "??", "?.", "++", "--", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "**", "<<", ">>", ..."{}()[];,<>+-*/%&|^!~?:=.@"];
const isNl = (c: string) => c === "\n" || c === "\r" || c === "\u2028" || c === "\u2029";
export class SyntaxErr extends Error {}
const posOf = (src: string, i: number) => { const before = src.slice(0, i).split(/\r\n|[\n\r\u2028\u2029]/); return `(${before.length}:${before[before.length - 1].length})`; };

/** Decode the escapes in a string or template body; null if a template escape is invalid. */
function cook(raw: string, template: boolean): string | null {
  let out = "";
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (c !== "\\") { out += c === "\r" && template ? (raw[i + 1] === "\n" ? "" : "\n") : c; continue; }
    const d = raw[++i];
    if (d === undefined) return null;
    const simple: Record<string, string> = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", v: "\v", "0": "\0" };
    if (d in simple && !(d === "0" && /\d/.test(raw[i + 1] ?? ""))) out += simple[d];
    else if (d === "x") { const h = raw.slice(i + 1, i + 3); if (!/^[\da-fA-F]{2}$/.test(h)) return null; out += String.fromCharCode(parseInt(h, 16)); i += 2; }
    else if (d === "u") {
      if (raw[i + 1] === "{") { const e = raw.indexOf("}", i); const h = raw.slice(i + 2, e); if (e < 0 || !/^[\da-fA-F]+$/.test(h) || parseInt(h, 16) > 0x10ffff) return null; out += String.fromCodePoint(parseInt(h, 16)); i = e; }
      else { const h = raw.slice(i + 1, i + 5); if (!/^[\da-fA-F]{4}$/.test(h)) return null; out += String.fromCharCode(parseInt(h, 16)); i += 4; }
    } else if (isNl(d)) { if (d === "\r" && raw[i + 1] === "\n") i++; }
    else if (/[0-7]/.test(d)) { if (template) return null; const m = raw.slice(i).match(/^[0-3]?[0-7]{1,2}|^[0-7]/)!; out += String.fromCharCode(parseInt(m[0], 8)); i += m[0].length - 1; }
    else if (/[89]/.test(d) && template) return null;
    else out += d;
  }
  return out;
}

export function tokenize(src: string, opt: { comments?: boolean; generic?: boolean } = {}): Tok[] {
  const toks: Tok[] = [], stack: string[] = [], parens: boolean[] = [];
  let condClosed = false; // the last ")" closed an if/while/for/with condition, so a regex may follow
  let i = 0, nl = false;
  const lastSig = () => { for (let k = toks.length - 1; k >= 0; k--) if (toks[k].type !== "comment") return toks[k]; return undefined; };
  const regexOK = () => { const p = lastSig(); return !p || (p.type === "punc" ? !["]", "}"].includes(p.value) && (p.value !== ")" || condClosed) : p.type === "name" ? REGEX_AFTER.has(p.value) : false); };
  const err = (m: string): never => { throw new SyntaxErr(`${m} ${posOf(src, i)}`); };
  const readTemplate = (start: number, head: boolean) => {
    let j = i;
    while (j < src.length && src[j] !== "`" && !(src[j] === "$" && src[j + 1] === "{")) j += src[j] === "\\" ? 2 : 1;
    if (j >= src.length) err("Unterminated template");
    const raw = src.slice(i, j), tail = src[j] === "`";
    i = j + (tail ? 1 : 2);
    if (!tail) stack.push("tmpl");
    toks.push({ type: "tmpl", value: raw, cooked: cook(raw, true), tail, head, start, end: i, nl });
    nl = false;
  };
  while (i < src.length) {
    const c = src[i], start = i;
    if (isNl(c)) { nl = true; i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    const push = (type: Tok["type"], value: string, extra: Partial<Tok> = {}) => { toks.push({ type, value, start, end: i, nl, ...extra }); if (type !== "comment") nl = false; };
    if (src.startsWith("//", i) || (i === 0 && src.startsWith("#!")) || (opt.generic && c === "#" && (!toks.length || /\n\s*$/.test(src.slice(0, i))))) {
      while (i < src.length && !isNl(src[i])) i++;
      if (opt.comments) push("comment", src.slice(start, i));
      continue;
    }
    if (src.startsWith("/*", i)) {
      const e = src.indexOf("*/", i + 2);
      if (e < 0) err("Unterminated comment");
      i = e + 2;
      if (/[\n\r\u2028\u2029]/.test(src.slice(start, i))) nl = true;
      if (opt.comments) push("comment", src.slice(start, i));
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < src.length && src[j] !== c) { if (isNl(src[j]) && !opt.generic) err("Unterminated string"); j += src[j] === "\\" ? (src[j + 1] === "\r" && src[j + 2] === "\n" ? 3 : 2) : 1; }
      if (j >= src.length) err("Unterminated string");
      i = j + 1;
      push("str", src.slice(start, i), { cooked: cook(src.slice(start + 1, j), false) });
      continue;
    }
    if (c === "`" && !opt.generic) { i++; readTemplate(start, true); continue; }
    if (c === "}" && stack[stack.length - 1] === "tmpl") { stack.pop(); i++; readTemplate(start, false); continue; }
    let m: RegExpMatchArray | null;
    if (/\d/.test(c) || (c === "." && /\d/.test(src[i + 1] ?? ""))) {
      m = src.slice(i).match(/^(0[xX][\da-fA-F_]+|0[oO][0-7_]+|0[bB][01_]+|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:[eE][+-]?\d[\d_]*)?)(n?)/)!;
      i += m[0].length;
      if (/^[A-Za-z_$]/.test(src[i] ?? "") && !opt.generic) err("Identifier directly after number");
      push(m[2] ? "bigint" : "num", m[0]);
      continue;
    }
    if ((m = src.slice(i).match(/^[A-Za-z_$\u0080-￿][\w$\u0080-￿]*/))) { i += m[0].length; push("name", m[0]); continue; }
    if (c === "#" && !opt.generic && (m = src.slice(i).match(/^#[A-Za-z_$\u0080-￿][\w$\u0080-￿]*/))) { i += m[0].length; push("private", m[0]); continue; }
    if (c === "/" && !opt.generic && regexOK()) {
      let j = i + 1, cls = false;
      for (; j < src.length && (src[j] !== "/" || cls); j++) { if (isNl(src[j])) err("Unterminated regular expression"); if (src[j] === "\\") j++; else if (src[j] === "[") cls = true; else if (src[j] === "]") cls = false; }
      if (j >= src.length) err("Unterminated regular expression");
      const flags = src.slice(j + 1).match(/^[a-z]*/)![0];
      i = j + 1 + flags.length;
      push("regex", src.slice(start, i), { flags });
      continue;
    }
    const gp = opt.generic ? ["<=>", "->", "::", ":=", "<-"].find((x) => src.startsWith(x, i)) : undefined;
    if (gp) { i += gp.length; push("punc", gp); continue; }
    const p = PUNCS.find((x) => src.startsWith(x, i) && !(x === "?." && /\d/.test(src[i + 2] ?? "")));
    if (p) {
      i += p.length;
      if (p === "{") stack.push("{"); else if (p === "}") stack.pop();
      else if (p === "(") { const q = lastSig(); parens.push(!!q && q.type === "name" && ["if", "while", "for", "with"].includes(q.value)); }
      else if (p === ")") condClosed = parens.pop() ?? false;
      push("punc", p);
      continue;
    }
    if (opt.generic) { i++; push("punc", c); continue; }
    err(`Unexpected character "${c}"`);
  }
  toks.push({ type: "eof", value: "", start: src.length, end: src.length, nl: true });
  return toks;
}

// ---------- parser ----------
const BINARY: Record<string, number> = { "??": 1, "||": 2, "&&": 3, "|": 4, "^": 5, "&": 6, "==": 7, "!=": 7, "===": 7, "!==": 7, "<": 8, ">": 8, "<=": 8, ">=": 8, instanceof: 8, in: 8, "<<": 9, ">>": 9, ">>>": 9, "+": 10, "-": 10, "*": 11, "/": 11, "%": 11, "**": 12 };
const ASSIGN = new Set(["=", "+=", "-=", "*=", "/=", "%=", "**=", "<<=", ">>=", ">>>=", "&=", "|=", "^=", "&&=", "||=", "??="]);
const RESERVED = new Set("break case catch class const continue debugger default delete do else export extends finally for function if import in instanceof new return super switch this throw try typeof var void while with null true false enum".split(" "));

export type ParseResult = Node & { asi?: number[] };
export function parse(src: string, sourceType: "script" | "module" = "script"): ParseResult {
  const ts = tokenize(src);
  let k = 0, inFunction = false, inAsync = sourceType === "module", inGenerator = false;
  const asi: number[] = [];
  const t = () => ts[k], peek = (n = 1) => ts[k + n];
  const err = (m?: string, tok = t()): never => { throw new SyntaxErr(`${m ?? `Unexpected ${tok.type === "eof" ? "end of input" : `token "${tok.value}"`}`} ${posOf(src, tok.start)}`); };
  const is = (v: string, tok = t()) => (tok.type === "punc" || tok.type === "name") && tok.value === v;
  const eat = (v: string) => (is(v) ? ts[k++] : null);
  const expect = (v: string) => eat(v) ?? err(`Expected "${v}" but found "${t().value || "end of input"}"`);
  const node = (type: string, start: number, props: Record<string, any>): Node => ({ type, start, end: ts[k - 1].end, ...props });
  const semi = () => {
    if (eat(";")) return;
    if (is("}") || t().type === "eof" || t().nl) { asi.push(ts[k - 1].end); return; }
    err();
  };
  const ident = (allowReserved = false): Node => {
    const tok = t();
    if (tok.type !== "name" || (!allowReserved && RESERVED.has(tok.value))) err();
    k++;
    return { type: "Identifier", start: tok.start, end: tok.end, name: tok.value };
  };
  const literalOf = (tok: Tok): Node => {
    const lit = (value: unknown, extra = {}) => ({ type: "Literal", start: tok.start, end: tok.end, value, raw: tok.value, ...extra });
    if (tok.type === "str") return lit(tok.cooked);
    if (tok.type === "num") { const v = tok.value.replace(/_/g, ""); return lit(/^0[0-7]+$/.test(v) ? parseInt(v, 8) : /^0[oObB]/.test(v) ? parseInt(v.slice(2), /^0[oO]/.test(v) ? 8 : 2) : Number(v)); }
    if (tok.type === "bigint") { const v = BigInt(tok.value.slice(0, -1).replace(/_/g, "")); return lit(v, { bigint: v.toString() }); }
    const body = tok.value.slice(1, tok.value.length - (tok.flags!.length + 1));
    let value: RegExp | null = null;
    try { value = new RegExp(body, tok.flags); } catch { /* the engine may not support this regex; ESTree allows null */ }
    return lit(value, { regex: { pattern: body, flags: tok.flags } });
  };

  // ----- statements -----
  function program(): ParseResult {
    const body = directives(() => t().type !== "eof", true);
    return { type: "Program", start: 0, end: src.length, body, sourceType, asi };
  }
  function directives(more: () => boolean, top: boolean): Node[] {
    const body: Node[] = [];
    let prologue = true;
    while (more()) {
      const s = statement(top);
      if (prologue && s.type === "ExpressionStatement" && s.expression.type === "Literal" && typeof s.expression.value === "string" && src[s.expression.start] !== "(") s.directive = s.expression.raw.slice(1, -1);
      else prologue = false;
      body.push(s);
    }
    return body;
  }
  function block(): Node { const s = t().start; expect("{"); const body: Node[] = []; while (!is("}")) body.push(statement()); k++; return node("BlockStatement", s, { body }); }
  function funcBody(isAsync: boolean, isGen: boolean, arrow = false): Node {
    const saved = [inFunction, inAsync, inGenerator];
    inFunction = true; inAsync = isAsync; inGenerator = isGen && !arrow;
    const s = t().start; expect("{");
    const body = directives(() => !is("}"), false); k++;
    [inFunction, inAsync, inGenerator] = saved;
    return node("BlockStatement", s, { body });
  }
  function varDecl(kind: string, inFor = false): Node {
    const s = t().start; k++;
    const declarations: Node[] = [];
    do {
      const ds = t().start, id = bindingTarget();
      const init = eat("=") ? assign(inFor) : null;
      declarations.push(node("VariableDeclarator", ds, { id, init }));
    } while (eat(","));
    if (!inFor) semi();
    return node("VariableDeclaration", s, { declarations, kind });
  }
  const isLet = () => is("let") && (peek().type === "name" || is("[", peek()) || is("{", peek()));
  function statement(top = false): Node {
    const tok = t(), s = tok.start;
    if (tok.type === "punc") {
      if (tok.value === "{") return block();
      if (tok.value === ";") { k++; return node("EmptyStatement", s, {}); }
    }
    if (tok.type === "name") switch (tok.value) {
      case "var": case "const": return varDecl(tok.value);
      case "let": if (isLet()) return varDecl("let"); break;
      case "function": return func(true, false);
      case "async": if (is("function", peek()) && !peek().nl) { k++; return func(true, true, s); } break;
      case "class": return klass(true);
      case "if": { k++; expect("("); const test = expr(); expect(")"); const consequent = statement(); const alternate = eat("else") ? statement() : null; return node("IfStatement", s, { test, consequent, alternate }); }
      case "while": { k++; expect("("); const test = expr(); expect(")"); return node("WhileStatement", s, { test, body: statement() }); }
      case "do": { k++; const body = statement(); expect("while"); expect("("); const test = expr(); expect(")"); eat(";"); return node("DoWhileStatement", s, { body, test }); }
      case "for": return forStmt();
      case "return": { if (!inFunction) err("'return' outside of function"); k++; const argument = is(";") || is("}") || t().nl || t().type === "eof" ? null : expr(); semi(); return node("ReturnStatement", s, { argument }); }
      case "break": case "continue": { k++; const label = t().type === "name" && !t().nl && !RESERVED.has(t().value) ? ident() : null; semi(); return node(tok.value === "break" ? "BreakStatement" : "ContinueStatement", s, { label }); }
      case "throw": { k++; if (t().nl) err("Illegal newline after throw"); const argument = expr(); semi(); return node("ThrowStatement", s, { argument }); }
      case "try": {
        k++; const b = block(); let handler: Node | null = null, finalizer: Node | null = null;
        if (is("catch")) { const cs = t().start; k++; let param: Node | null = null; if (eat("(")) { param = bindingTarget(); expect(")"); } handler = node("CatchClause", cs, { param, body: block() }); }
        if (eat("finally")) finalizer = block();
        if (!handler && !finalizer) err("Missing catch or finally after try");
        return node("TryStatement", s, { block: b, handler, finalizer });
      }
      case "switch": {
        k++; expect("("); const discriminant = expr(); expect(")"); expect("{");
        const cases: Node[] = [];
        while (!eat("}")) {
          const cs = t().start;
          let test: Node | null = null;
          if (eat("case")) test = expr(); else expect("default");
          expect(":");
          const consequent: Node[] = [];
          while (!is("case") && !is("default") && !is("}")) consequent.push(statement());
          cases.push(node("SwitchCase", cs, { consequent, test }));
        }
        return node("SwitchStatement", s, { discriminant, cases });
      }
      case "debugger": k++; semi(); return node("DebuggerStatement", s, {});
      case "with": { k++; expect("("); const object = expr(); expect(")"); return node("WithStatement", s, { object, body: statement() }); }
      case "import": if (!is("(", peek()) && !is(".", peek())) { if (!top || sourceType !== "module") err("'import' and 'export' may appear only with 'sourceType: module'"); return importDecl(); } break;
      case "export": if (!top || sourceType !== "module") err("'import' and 'export' may appear only with 'sourceType: module'"); return exportDecl();
    }
    if (tok.type === "name" && is(":", peek()) && !RESERVED.has(tok.value)) { const label = ident(); k++; return node("LabeledStatement", s, { body: statement(), label }); }
    const expression = expr();
    semi();
    return node("ExpressionStatement", s, { expression });
  }
  function forStmt(): Node {
    const s = t().start; k++;
    const isAwait = !!eat("await");
    expect("(");
    let init: Node | null = null;
    if (is(";")) { /* empty init */ }
    else if (is("var") || is("const") || isLet()) init = varDecl(t().value, true);
    else init = expr(true);
    if (is("of") || is("in")) {
      const type = t().value === "of" ? "ForOfStatement" : "ForInStatement"; k++;
      const left = init!.type === "VariableDeclaration" ? init! : toPattern(init!);
      const right = type === "ForOfStatement" ? assign() : expr();
      expect(")");
      return node(type, s, { ...(type === "ForOfStatement" ? { await: isAwait } : {}), left, right, body: statement() });
    }
    expect(";"); const test = is(";") ? null : expr(); expect(";"); const update = is(")") ? null : expr(); expect(")");
    return node("ForStatement", s, { init, test, update, body: statement() });
  }
  function moduleName(): Node { const tok = t(); if (tok.type !== "str") err(); k++; return literalOf(tok); }
  const specName = () => (t().type === "str" ? (k++, literalOf(ts[k - 1])) : ident(true));
  function importDecl(): Node {
    const s = t().start; k++;
    const specifiers: Node[] = [];
    if (t().type !== "str") {
      if (t().type === "name" && !is("{") ) { const ls = t().start, local = ident(); specifiers.push(node("ImportDefaultSpecifier", ls, { local })); eat(","); }
      if (is("*")) { const ns = t().start; k++; expect("as"); specifiers.push(node("ImportNamespaceSpecifier", ns, { local: ident() })); }
      else if (eat("{")) while (!eat("}")) { const ss = t().start, imported = specName(); const local = eat("as") ? ident() : { ...imported }; specifiers.push(node("ImportSpecifier", ss, { imported, local })); if (!is("}")) expect(","); }
      expect("from");
    }
    const source = moduleName(); semi();
    return node("ImportDeclaration", s, { specifiers, source });
  }
  function exportDecl(): Node {
    const s = t().start; k++;
    if (eat("*")) { const exported = eat("as") ? specName() : null; expect("from"); const source = moduleName(); semi(); return node("ExportAllDeclaration", s, { exported, source }); }
    if (eat("default")) {
      let declaration: Node;
      if (is("function") || (is("async") && is("function", peek()))) { const fs = t().start; if (eat("async")) declaration = func(true, true, fs, true); else declaration = func(true, false, fs, true); }
      else if (is("class")) declaration = klass(true, true);
      else { declaration = assign(); semi(); }
      return node("ExportDefaultDeclaration", s, { declaration });
    }
    if (eat("{")) {
      const specifiers: Node[] = [];
      while (!eat("}")) { const ss = t().start, local = specName(); const exported = eat("as") ? specName() : { ...local }; specifiers.push(node("ExportSpecifier", ss, { local, exported })); if (!is("}")) expect(","); }
      const source = eat("from") ? moduleName() : null; semi();
      return node("ExportNamedDeclaration", s, { declaration: null, specifiers, source });
    }
    return node("ExportNamedDeclaration", s, { declaration: statement(), specifiers: [], source: null });
  }

  // ----- functions and classes -----
  function params(): Node[] {
    expect("(");
    const ps: Node[] = [];
    while (!eat(")")) {
      if (is("...")) { const rs = t().start; k++; ps.push(node("RestElement", rs, { argument: bindingTarget() })); eat(","); expect(")"); break; }
      ps.push(bindingElement());
      if (!is(")")) expect(",");
    }
    return ps;
  }
  function func(decl: boolean, isAsync: boolean, start = t().start, optionalId = false): Node {
    expect("function");
    const generator = !!eat("*");
    const id = t().type === "name" && !is("(") ? ident() : decl && !optionalId ? err("Function name expected") : null;
    const saved = [inAsync, inGenerator];
    inAsync = isAsync; inGenerator = generator;
    const ps = params();
    [inAsync, inGenerator] = saved;
    const body = funcBody(isAsync, generator);
    return node(decl ? "FunctionDeclaration" : "FunctionExpression", start, { id, expression: false, generator, async: isAsync, params: ps, body });
  }
  function method(start: number, isAsync: boolean, generator: boolean): Node {
    const saved = [inAsync, inGenerator];
    inAsync = isAsync; inGenerator = generator;
    const ps = params();
    [inAsync, inGenerator] = saved;
    const body = funcBody(isAsync, generator);
    return node("FunctionExpression", start, { id: null, expression: false, generator, async: isAsync, params: ps, body });
  }
  /** key of an object property or class member: [key, computed] */
  function propKey(): [Node, boolean] {
    const tok = t();
    if (eat("[")) { const key = assign(); expect("]"); return [key, true]; }
    if (tok.type === "str" || tok.type === "num" || tok.type === "bigint") { k++; return [literalOf(tok), false]; }
    if (tok.type === "private") { k++; return [{ type: "PrivateIdentifier", start: tok.start, end: tok.end, name: tok.value.slice(1) }, false]; }
    return [ident(true), false];
  }
  function klass(decl: boolean, optionalId = false): Node {
    const s = t().start; expect("class");
    const id = t().type === "name" && !is("extends") && !is("{") ? ident() : decl && !optionalId ? err("Class name expected") : null;
    const superClass = eat("extends") ? unaryOrHigher() : null;
    const bs = t().start; expect("{");
    const body: Node[] = [];
    while (!eat("}")) {
      if (eat(";")) continue;
      const ms = t().start;
      const modifier = (name: string) => is(name) && !is("(", peek()) && !is("=", peek()) && !is(";", peek()) && !is("}", peek());
      const isStatic = modifier("static") ? (k++, true) : false;
      if (isStatic && is("{")) { const b = block(); body.push({ ...b, type: "StaticBlock", start: ms }); continue; }
      const isAsync = modifier("async") && !peek().nl ? (k++, true) : false;
      const generator = !!eat("*");
      let kind = "method";
      if ((is("get") || is("set")) && !isAsync && !generator && !is("(", peek()) && !is("=", peek()) && !is(";", peek()) && !is("}", peek())) { kind = t().value; k++; }
      const [key, computed] = propKey();
      if (is("(")) {
        const value = method(t().start, isAsync, generator);
        if (!computed && !isStatic && ((key.type === "Identifier" && key.name === "constructor") || (key.type === "Literal" && key.value === "constructor"))) kind = "constructor";
        body.push(node("MethodDefinition", ms, { static: isStatic, computed, key, kind, value }));
      } else {
        const saved = inFunction; inFunction = true;
        const value = eat("=") ? assign() : null;
        inFunction = saved;
        semi();
        body.push(node("PropertyDefinition", ms, { static: isStatic, computed, key, value }));
      }
    }
    return node(decl ? "ClassDeclaration" : "ClassExpression", s, { id, superClass, body: node("ClassBody", bs, { body }) });
  }

  // ----- patterns -----
  function bindingTarget(): Node {
    if (is("[") || is("{")) return toPattern(primary());
    return ident();
  }
  function bindingElement(): Node {
    const s = t().start, target = bindingTarget();
    return eat("=") ? node("AssignmentPattern", s, { left: target, right: assign() }) : target;
  }
  function toPattern(n: Node): Node {
    switch (n.type) {
      case "Identifier": case "MemberExpression": case "ObjectPattern": case "ArrayPattern": case "AssignmentPattern": case "RestElement": return n;
      case "ObjectExpression": return { ...n, type: "ObjectPattern", properties: n.properties.map((p: Node) => (p.type === "SpreadElement" ? { ...p, type: "RestElement", argument: toPattern(p.argument) } : { ...p, value: toPattern(p.value) })) };
      case "ArrayExpression": return { ...n, type: "ArrayPattern", elements: n.elements.map((e: Node | null) => (e === null ? null : e.type === "SpreadElement" ? { ...e, type: "RestElement", argument: toPattern(e.argument) } : toPattern(e))) };
      case "AssignmentExpression": if (n.operator === "=") return { type: "AssignmentPattern", start: n.start, end: n.end, left: toPattern(n.left), right: n.right }; break;
    }
    return err("Invalid destructuring assignment target", ts.find((x) => x.start === n.start) ?? t());
  }

  // ----- expressions -----
  function expr(noIn = false): Node {
    const s = t().start, e = assign(noIn);
    if (!is(",")) return e;
    const expressions = [e];
    while (eat(",")) expressions.push(assign(noIn));
    return node("SequenceExpression", s, { expressions });
  }
  function arrowAhead(): boolean { // at "(": is this the parameter list of an arrow function?
    let d = 0, j = k;
    for (; j < ts.length; j++) { const v = ts[j]; if (v.type === "eof") return false; if (v.type === "punc" && "([{".includes(v.value)) d++; else if (v.type === "punc" && ")]}".includes(v.value)) { d--; if (!d) break; } }
    return is("=>", ts[j + 1]) && !ts[j + 1].nl;
  }
  function arrow(start: number, ps: Node[], isAsync: boolean): Node {
    expect("=>");
    if (is("{")) { const body = funcBody(isAsync, false, true); return node("ArrowFunctionExpression", start, { id: null, expression: false, generator: false, async: isAsync, params: ps, body }); }
    const saved = [inAsync, inGenerator, inFunction];
    inAsync = isAsync; inGenerator = false; inFunction = true;
    const body = assign();
    [inAsync, inGenerator, inFunction] = saved;
    return node("ArrowFunctionExpression", start, { id: null, expression: true, generator: false, async: isAsync, params: ps, body });
  }
  function assign(noIn = false): Node {
    const s = t().start;
    if (is("yield") && inGenerator) {
      k++;
      if (is(")") || is("]") || is("}") || is(",") || is(";") || is(":") || t().nl || t().type === "eof") return node("YieldExpression", s, { delegate: false, argument: null });
      const delegate = !!eat("*");
      return node("YieldExpression", s, { delegate, argument: assign(noIn) });
    }
    if (is("async") && !peek().nl) {
      if (peek().type === "name" && is("=>", peek(2))) { k++; return arrow(s, [ident()], true); }
      if (is("(", peek())) { k++; if (arrowAhead()) { const saved = inAsync; inAsync = true; const ps = params(); inAsync = saved; return arrow(s, ps, true); } k--; }
    }
    if (is("(") && arrowAhead()) return arrow(s, params(), false);
    if (t().type === "name" && is("=>", peek()) && !peek().nl) { const p = ident(); return arrow(s, [p], false); }
    const left = conditional(noIn);
    const op = t();
    if (op.type === "punc" && ASSIGN.has(op.value)) {
      k++;
      const target = op.value === "=" ? toPattern(left) : left.type === "Identifier" || left.type === "MemberExpression" ? left : err("Invalid left-hand side in assignment");
      return node("AssignmentExpression", s, { operator: op.value, left: target, right: assign(noIn) });
    }
    return left;
  }
  function conditional(noIn: boolean): Node {
    const s = t().start, test = binary(0, noIn);
    if (!eat("?")) return test;
    const consequent = assign(); expect(":");
    return node("ConditionalExpression", s, { test, consequent, alternate: assign(noIn) });
  }
  function binary(minPrec: number, noIn: boolean): Node {
    const s = t().start;
    let left = unaryOrHigher();
    for (;;) {
      const op = t(), prec = (op.type === "punc" || (op.type === "name" && (op.value === "instanceof" || op.value === "in"))) ? BINARY[op.value] : undefined;
      if (prec === undefined || prec <= minPrec - (op.value === "**" ? 1 : 0) || (noIn && op.value === "in")) return left;
      k++;
      const right = binary(op.value === "**" ? prec - 1 : prec, noIn);
      left = node(["||", "&&", "??"].includes(op.value) ? "LogicalExpression" : "BinaryExpression", s, { left, operator: op.value, right });
    }
  }
  function unaryOrHigher(): Node {
    const tok = t(), s = tok.start;
    if ((tok.type === "punc" && ["!", "~", "+", "-"].includes(tok.value)) || (tok.type === "name" && ["typeof", "void", "delete"].includes(tok.value))) {
      k++;
      const argument = unaryOrHigher();
      if (is("**")) err("Unary operator used immediately before exponentiation expression");
      return node("UnaryExpression", s, { operator: tok.value, prefix: true, argument });
    }
    if (tok.type === "punc" && (tok.value === "++" || tok.value === "--")) { k++; const argument = unaryOrHigher(); return node("UpdateExpression", s, { operator: tok.value, prefix: true, argument }); }
    if (is("await") && (inAsync || (!inFunction && sourceType === "module"))) { k++; return node("AwaitExpression", s, { argument: unaryOrHigher() }); }
    const e = callOrMember();
    if ((is("++") || is("--")) && !t().nl) { const op = ts[k++].value; if (e.type !== "Identifier" && e.type !== "MemberExpression") err("Invalid left-hand side expression in postfix operation"); return node("UpdateExpression", s, { operator: op, prefix: false, argument: e }); }
    return e;
  }
  function args(): Node[] {
    expect("(");
    const out: Node[] = [];
    while (!eat(")")) { if (is("...")) { const ss = t().start; k++; out.push(node("SpreadElement", ss, { argument: assign() })); } else out.push(assign()); if (!is(")")) expect(","); }
    return out;
  }
  function template(tag: Node | null, s: number): Node {
    const ts0 = t().start, quasis: Node[] = [], expressions: Node[] = [];
    for (;;) {
      const q = t();
      if (q.type !== "tmpl") err();
      k++;
      if (q.cooked === null && !tag) err("Bad escape sequence in untagged template literal");
      quasis.push({ type: "TemplateElement", start: q.start + 1, end: q.end - (q.tail ? 1 : 2), value: { raw: q.value.replace(/\r\n?/g, "\n"), cooked: q.cooked }, tail: !!q.tail });
      if (q.tail) break;
      expressions.push(expr());
    }
    const quasi = node("TemplateLiteral", ts0, { expressions, quasis });
    return tag ? node("TaggedTemplateExpression", s, { tag, quasi }) : quasi;
  }
  function callOrMember(): Node {
    const s = t().start;
    let e: Node;
    if (is("new")) {
      k++;
      if (eat(".")) { const property = ident(true); e = node("MetaProperty", s, { meta: { type: "Identifier", start: s, end: s + 3, name: "new" }, property }); }
      else {
        let callee = is("new") ? callOrMemberNoCall() : primary();
        for (;;) {
          if (eat(".")) { const property = t().type === "private" ? propKey()[0] : ident(true); callee = node("MemberExpression", s, { object: callee, property, computed: false, optional: false }); }
          else if (eat("[")) { const property = expr(); expect("]"); callee = node("MemberExpression", s, { object: callee, property, computed: true, optional: false }); }
          else if (t().type === "tmpl" && t().head) callee = template(callee, s);
          else break;
        }
        e = node("NewExpression", s, { callee, arguments: is("(") ? args() : [] });
      }
    } else e = primary();
    let chained = false;
    for (;;) {
      if (eat(".")) { const property = t().type === "private" ? propKey()[0] : ident(true); e = node("MemberExpression", s, { object: e, property, computed: false, optional: false }); }
      else if (is("?.")) {
        k++; chained = true;
        if (is("(")) e = node("CallExpression", s, { callee: e, arguments: args(), optional: true });
        else if (eat("[")) { const property = expr(); expect("]"); e = node("MemberExpression", s, { object: e, property, computed: true, optional: true }); }
        else { const property = t().type === "private" ? propKey()[0] : ident(true); e = node("MemberExpression", s, { object: e, property, computed: false, optional: true }); }
      }
      else if (eat("[")) { const property = expr(); expect("]"); e = node("MemberExpression", s, { object: e, property, computed: true, optional: false }); }
      else if (is("(")) e = node("CallExpression", s, { callee: e, arguments: args(), optional: false });
      else if (t().type === "tmpl" && t().head) { if (chained) err("Invalid tagged template on optional chain"); e = template(e, s); }
      else break;
    }
    return chained ? node("ChainExpression", s, { expression: e }) : e;
  }
  function callOrMemberNoCall(): Node { // `new new X()()`: the inner new takes its own arguments
    const s = t().start; k++;
    const callee = is("new") ? callOrMemberNoCall() : primary();
    return node("NewExpression", s, { callee, arguments: is("(") ? args() : [] });
  }
  function primary(): Node {
    const tok = t(), s = tok.start;
    switch (tok.type) {
      case "num": case "str": case "bigint": case "regex": k++; return literalOf(tok);
      case "tmpl": return template(null, s);
      case "private": if (is("in", peek())) { k++; return { type: "PrivateIdentifier", start: tok.start, end: tok.end, name: tok.value.slice(1) }; } return err();
      case "name":
        switch (tok.value) {
          case "this": k++; return node("ThisExpression", s, {});
          case "super": k++; return node("Super", s, {});
          case "null": k++; return { type: "Literal", start: s, end: tok.end, value: null, raw: "null" };
          case "true": case "false": k++; return { type: "Literal", start: s, end: tok.end, value: tok.value === "true", raw: tok.value };
          case "function": return func(false, false);
          case "async": if (is("function", peek()) && !peek().nl) { k++; return func(false, true, s); } break;
          case "class": return klass(false);
          case "import": { k++; if (eat(".")) { const property = ident(true); return node("MetaProperty", s, { meta: { type: "Identifier", start: s, end: s + 6, name: "import" }, property }); } expect("("); const source = assign(); const options = eat(",") && !is(")") ? assign() : null; eat(","); expect(")"); return node("ImportExpression", s, { source, options }); }
        }
        return ident();
      case "punc":
        if (tok.value === "(") { k++; const e = expr(); expect(")"); return e; }
        if (tok.value === "[") {
          k++;
          const elements: (Node | null)[] = [];
          while (!eat("]")) {
            if (is(",")) { k++; elements.push(null); continue; }
            if (is("...")) { const ss = t().start; k++; elements.push(node("SpreadElement", ss, { argument: assign() })); } else elements.push(assign());
            if (!is("]")) expect(",");
          }
          return node("ArrayExpression", s, { elements });
        }
        if (tok.value === "{") {
          k++;
          const properties: Node[] = [];
          while (!eat("}")) {
            const ps = t().start;
            if (is("...")) { k++; properties.push(node("SpreadElement", ps, { argument: assign() })); }
            else {
              const isAsync = is("async") && !is("(", peek()) && !is(":", peek()) && !is(",", peek()) && !is("}", peek()) && !is("=", peek()) && !peek().nl ? (k++, true) : false;
              const generator = !!eat("*");
              let kind = "init";
              if ((is("get") || is("set")) && !isAsync && !generator && !is("(", peek()) && !is(":", peek()) && !is(",", peek()) && !is("}", peek()) && !is("=", peek())) { kind = t().value; k++; }
              const keyTok = t(), [key, computed] = propKey();
              if (is("(")) properties.push(node("Property", ps, { method: kind === "init", shorthand: false, computed, key, kind, value: method(t().start, isAsync, generator) }));
              else if (eat(":")) properties.push(node("Property", ps, { method: false, shorthand: false, computed, key, value: assign(), kind: "init" }));
              else {
                if (keyTok.type !== "name" || computed) err();
                const value = is("=") ? (k++, node("AssignmentPattern", ps, { left: { ...key }, right: assign() })) : { ...key };
                properties.push(node("Property", ps, { method: false, shorthand: true, computed: false, key, kind: "init", value }));
              }
            }
            if (!is("}")) expect(",");
          }
          return node("ObjectExpression", s, { properties });
        }
    }
    return err();
  }
  return program();
}

/** Drop position fields (and our ASI notes) so trees can be compared or printed compactly. */
export const strip = (n: any): any => (Array.isArray(n) ? n.map(strip) : n && typeof n === "object" && !(n instanceof RegExp) ? Object.fromEntries(Object.entries(n).filter(([k]) => k !== "start" && k !== "end" && k !== "asi").map(([k, v]) => [k, strip(v)])) : n);
