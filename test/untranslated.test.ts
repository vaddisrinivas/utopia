// Fails when a new English literal reaches the screen without the string system: shell JSX text and label-like props must go through w()/t();
// system apps and the starters must have every shown string in the words tables of the Indian languages.
import { describe, expect, it, vi } from "vitest";
import ts from "typescript";
import { readFileSync, readdirSync, statSync } from "node:fs";

import { compile } from "../scripts/lib/catalog";
vi.doMock("expo-localization", () => ({ getLocales: () => [] }));
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: () => null, setItem() {}, removeItem() {} } });
const { untranslated } = await import("../src/shell/strings/localize");

const files = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = `${d}/${f}`; return statSync(p).isDirectory() ? files(p) : /\.tsx$/.test(f) && !/\.test\./.test(f) ? [p] : []; });
const PROPS = /^(label|title|placeholder|accessibilityLabel|caption|hint|subtitle|description|text)$/;
const strip = (s: string) => { let p = ""; while (p !== s) { p = s; s = s.replace(/\$\{[^{}]*\}|\{\w+\}/g, ""); } return s.replace(/\x27[^\x27]*\x27/g, "").replace(/^https?:.*/, "").replace(/\bPDF\b/g, ""); };
const BRAND = /^(Utopia|Face ID|Wi-?Fi|PDF|QR|AI|Nostr|Google|Drive|OK|CSV|JSON|URL|MCP|GPS|NFC)$/;
// debug/developer screens whose words stay English on purpose
const DEV = /(debug|Debug|ErrorBoundary|core\/draw)/;

describe("no English literal reaches the screen unwrapped", () => {
  it("JSX text and label-like props in src/app, src/shell, packages/core", () => {
    const left: string[] = [];
    for (const f of ["src/app", "src/shell", "packages/core"].flatMap(files).filter((f) => !DEV.test(f))) {
      const src = readFileSync(f, "utf8");
      const sf = ts.createSourceFile(f, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
      const flag = (n: ts.Node, s: string) => { if (/\p{L}{3}/u.test(s) && !BRAND.test(s.trim()) && !/^[\w./:#@-]+$/.test(s.trim())) left.push(`${f}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1} ${s.trim().slice(0, 60)}`); };
      (function v(n: ts.Node) {
        if (ts.isJsxText(n)) flag(n, n.text);
        if (ts.isJsxAttribute(n) && PROPS.test(n.name.getText()) && n.initializer && ts.isStringLiteral(n.initializer)) flag(n, n.initializer.text);
        ts.forEachChild(n, v);
      })(sf);
    }
    expect(left).toEqual([]);
  });

  it("system apps and starters have a word for every shown string in te, hi, mr, kn, ta", () => {
    const apps = [["apps/system", /./], ["apps", /^(food|habits|my-day|showcase|business-card|money|notes)\./]] as const;
    const left: string[] = [];
    for (const [dir, only] of apps) for (const f of readdirSync(dir).filter((f) => f.endsWith(".utopia.json") && only.test(f) && !/^(design|eval|debug)\./.test(f))) { // design, eval and debug are developer screens (debug builds only): English on purpose
      const pkg = compile(JSON.parse(readFileSync(`${dir}/${f}`, "utf8")));
      for (const l of ["te", "hi", "mr", "kn", "ta"]) for (const s of untranslated(pkg, l)) if (!/^\$\{t\(/.test(s) && !BRAND.test(s) && /\p{L}{2}/u.test(strip(s))) left.push(`${l} ${f}: ${s.slice(0, 70)}`);
    }
    expect(left).toEqual([]);
  });

  it("what stands on Home, Discover and Storage is in every language", () => {
    const shown = ["All apps", "Update", "Browser storage", "Your Google account", "Encrypted in your own Google Drive.", "A folder", "Pair", "Find my devices nearby", "A shared app's link", "This app is locked.", "This device only: sync is off, nothing has left it", "1 thing today \u00b7 ${/$sys/feed/news} new", "${/$sys/feed/today} things today \u00b7 ${/$sys/feed/news} new"];
    const dir = "src/shell/strings/words", left = readdirSync(dir).filter((f) => /^\w\w\.json$/.test(f) && f !== "en.json").flatMap((f) => { const words = JSON.parse(readFileSync(`${dir}/${f}`, "utf8")) as Record<string, string>; return shown.filter((x) => !words[x] || words[x] === x).map((x) => `${f}: ${x}`); });
    expect(left).toEqual([]);
  });
});
