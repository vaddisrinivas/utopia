// The keys each component's renderer reads, taken from the renderers themselves, into packages/spec/component-props.json
// (lint's typo check). The basic components stay as written by hand; every other one is rewritten here.
//   tsx scripts/component-props.mts          write   |   --check   exit 1 if the file is behind the renderers
import { readFileSync, writeFileSync } from "node:fs";
import ts from "typescript";
import { BASIC_COMPONENT_TYPES } from "@utopia/a2ui/catalog";
import { utopiaCatalogSpec } from "@utopia/runtime/package";

const FILE = "packages/spec/component-props.json";

export function generate(): Record<string, unknown> {
  const config = ts.getParsedCommandLineOfConfigFile("tsconfig.json", {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {} })!;
  const sources = config.fileNames.filter((f) => /\/packages\/(kit|core)\/.*\.tsx?$/.test(f) && !/\.(test|gen)\./.test(f));
  const catalogs = config.fileNames.filter((f) => /\/packages\/kit\/capabilities\/index\.gen\.ts$/.test(f));
  const program = ts.createProgram([...sources, ...catalogs], config.options), checker = program.getTypeChecker();
  const basic = new Set<string>(BASIC_COMPONENT_TYPES), wanted = new Set([...utopiaCatalogSpec.components].filter((n) => !basic.has(n)));

  const bare = (n: ts.Node): ts.Node => (ts.isAsExpression(n) || ts.isParenthesizedExpression(n) || ts.isNonNullExpression(n) || ts.isSatisfiesExpression(n) ? bare(n.expression) : n);
  /** The one a component loaded when first shown loads: `later(() => import("./x").then((m) => m.Name))`. */
  const lazyPick = (n: ts.Node): ts.Node | undefined => {
    if (!ts.isArrowFunction(n) || n.parameters.length || !ts.isCallExpression(n.body) || !ts.isPropertyAccessExpression(n.body.expression) || n.body.expression.name.text !== "then") return;
    const pick = n.body.arguments[0];
    return pick && ts.isArrowFunction(pick) && ts.isPropertyAccessExpression(pick.body) ? pick.body : undefined;
  };
  /** What a name or `a.b` was declared as, through imports. */
  const declared = (n: ts.Node): ts.Node | undefined => {
    if (!ts.isIdentifier(n) && !ts.isPropertyAccessExpression(n)) return;
    let s = ts.isIdentifier(n) && ts.isShorthandPropertyAssignment(n.parent) ? checker.getShorthandAssignmentValueSymbol(n.parent) : checker.getSymbolAtLocation(ts.isIdentifier(n) ? n : n.name);
    if (s && s.flags & ts.SymbolFlags.Alias) s = checker.getAliasedSymbol(s);
    return s?.valueDeclaration;
  };
  const isFunction = (n: ts.Node) => ts.isArrowFunction(n) || ts.isFunctionExpression(n) || ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n);
  /** One step towards the function behind a node that is not one itself. */
  const behind = (n: ts.Node): ts.Node | undefined => {
    if (ts.isShorthandPropertyAssignment(n)) return n.name;
    if (ts.isVariableDeclaration(n) || ts.isPropertyAssignment(n)) return n.initializer;
    return declared(n);
  };
  /** The function a name or expression stands for, through imports, `memo(…)`, casts and `a = b`. */
  const functionOf = (node: ts.Node | undefined, seen = new Set<ts.Node>()): ts.SignatureDeclaration | undefined => {
    if (!node || seen.has(node)) return;
    seen.add(node);
    const n = bare(node), lazy = lazyPick(n);
    if (lazy) return functionOf(lazy, seen);
    if (isFunction(n)) return n as ts.SignatureDeclaration;
    if (ts.isCallExpression(n)) return n.arguments.map((a) => functionOf(a, seen)).find(Boolean);
    return functionOf(behind(n), seen);
  };

  /** Adds what `fn` reads of its `index`th parameter: of the definition itself, or of the props that carry it as `.def`. */
  const read = (fn: ts.SignatureDeclaration, index: number, isDef: boolean, out: Set<string>, done: Set<string>): void => {
    const param = fn.parameters[index], at = `${fn.getSourceFile().fileName}:${fn.pos}:${index}:${isDef}`;
    if (!param || done.has(at)) return;
    done.add(at);
    const defs = new Set<ts.Symbol>(), props = new Set<ts.Symbol>();
    const bind = (name: ts.BindingName, def: boolean): void => {
      if (ts.isIdentifier(name)) { const s = checker.getSymbolAtLocation(name); if (s) (def ? defs : props).add(s); return; }
      for (const e of name.elements) {
        if (!ts.isBindingElement(e)) continue;
        const key = (e.propertyName ?? e.name).getText();
        if (e.dotDotDotToken) bind(e.name, def);
        else if (def) out.add(key.replace(/^["']|["']$/g, ""));
        else if (key === "def") bind(e.name, true);
      }
    };
    bind(param.name, isDef);
    type Kind = "def" | "props" | undefined;
    const nameKind = (n: ts.Identifier): Kind => { const s = checker.getSymbolAtLocation(n); return s && defs.has(s) ? "def" : s && props.has(s) ? "props" : undefined; };
    const kind = (node: ts.Node): Kind => {
      const n = bare(node);
      if (ts.isIdentifier(n)) return nameKind(n);
      if (ts.isPropertyAccessExpression(n)) return n.name.text === "def" && kind(n.expression) === "props" ? "def" : undefined;
      if (ts.isObjectLiteralExpression(n)) return n.properties.some((p) => ts.isSpreadAssignment(p) && kind(p.expression) === "def") ? "def" : undefined;
      return undefined;
    };
    const pass = (callee: ts.Node, i: number, def: boolean) => { const f = functionOf(callee); if (f) read(f, i, def, out, done); };
    /** `<Other {...props} />` or `<Other def={def} />`: what Other reads counts too. */
    const passJsx = (n: ts.JsxOpeningElement | ts.JsxSelfClosingElement) => {
      for (const a of n.attributes.properties) {
        if (ts.isJsxSpreadAttribute(a) && kind(a.expression) === "props") pass(n.tagName, 0, false);
        if (ts.isJsxAttribute(a) && a.name.getText() === "def" && a.initializer && ts.isJsxExpression(a.initializer) && a.initializer.expression && kind(a.initializer.expression) === "def") pass(n.tagName, 0, false);
      }
    };
    /** A local reader, `const k = (name, d) => def[name] ?? d`: the names its callers pass. */
    const localReader = (n: ts.ElementAccessExpression, key: ts.Identifier) => {
      const arrow = ts.findAncestor(n, ts.isArrowFunction), at = arrow?.parameters.findIndex((p) => p.name.getText() === key.getText()) ?? -1;
      const name = arrow && ts.isVariableDeclaration(arrow.parent) ? arrow.parent.name.getText() : undefined;
      const calls = (c: ts.Node): void => { const a = ts.isCallExpression(c) && c.expression.getText() === name ? c.arguments[at] : undefined; if (a && ts.isStringLiteralLike(a)) out.add(a.text); ts.forEachChild(c, calls); };
      if (at >= 0 && name && "body" in fn && fn.body) calls(fn.body as ts.Node);
    };
    const element = (n: ts.ElementAccessExpression) => {
      if (kind(n.expression) !== "def") return;
      if (ts.isStringLiteralLike(n.argumentExpression)) out.add(n.argumentExpression.text);
      if (ts.isIdentifier(n.argumentExpression)) localReader(n, n.argumentExpression);
    };
    const visit = (n: ts.Node): void => {
      if (ts.isVariableDeclaration(n) && n.initializer) { const k = kind(n.initializer); if (k) bind(n.name, k === "def"); }
      if (ts.isPropertyAccessExpression(n) && kind(n.expression) === "def") out.add(n.name.text);
      if (ts.isElementAccessExpression(n)) element(n);
      if (ts.isCallExpression(n)) n.arguments.forEach((a, i) => { const k = kind(a); if (k) pass(n.expression, i, k === "def"); });
      if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) passJsx(n);
      ts.forEachChild(n, visit);
    };
    if ("body" in fn && fn.body) visit(fn.body as ts.Node);
  };

  const found = new Map<string, Set<string>>();
  const visit = (n: ts.Node): void => {
    if ((ts.isPropertyAssignment(n) || ts.isShorthandPropertyAssignment(n)) && ts.isObjectLiteralExpression(n.parent)) {
      const name = n.name.getText().replace(/^["']|["']$/g, "");
      const fn = wanted.has(name) ? functionOf(ts.isShorthandPropertyAssignment(n) ? n.name : n.initializer) : undefined;
      const first = fn?.parameters[0]?.getText() ?? "";
      if (fn && /\bdef\b|Props\b|ComponentRenderer|^p\b/.test(`${first} ${fn.parent.getText().slice(0, 80)}`)) {
        const out = found.get(name) ?? new Set<string>();
        read(fn, 0, false, out, new Set());
        if (out.size) found.set(name, out);
      }
    }
    ts.forEachChild(n, visit);
  };
  program.getSourceFiles().filter((s) => /\/packages\/(kit|core)\//.test(s.fileName)).forEach(visit);

  const written = JSON.parse(readFileSync(FILE, "utf8")) as Record<string, unknown>;
  const kept = Object.fromEntries(Object.entries(written).filter(([k]) => k === "_note" || basic.has(k)));
  return { ...kept, ...Object.fromEntries([...found].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, [...v].sort()])) };
}

if (process.argv[1]?.endsWith("component-props.mts")) {
  const next = generate(), text = `${JSON.stringify(next, null, 1)}\n`;
  const missing = [...utopiaCatalogSpec.components].filter((n) => !(n in next));
  if (process.argv.includes("--check")) { if (readFileSync(FILE, "utf8") !== text) { console.error(`${FILE} is behind the renderers: run npx tsx scripts/component-props.mts`); process.exit(1); } }
  else writeFileSync(FILE, text);
  console.log(`${Object.keys(next).length - 1} components; none found for: ${missing.join(", ") || "-"}`);
}
