// Offline error taxonomy: lists the places a person can read an error that hides its cause, so a guard (test/error-taxonomy.test.ts) can stop new ones.
//   node scripts/error-taxonomy.mts [--write]   prints counts; --write refreshes docs/error-taxonomy.json (the baseline only ever shrinks; the guard enforces it)
// Categories: raw (throw new Error with a sentence, not a UserError), masked (a catch that drops the caught error for a fixed sentence), collapsed (a regex that folds several causes into one sentence).
// A line (or the one above) ending in `// error-ok: <reason>` marks an internal/programmer error and is skipped. Plain Node (type stripping), regex only.
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";

export type Site = { file: string; line: number; kind: "raw" | "masked" | "collapsed" };
export const ROOTS = ["packages", "src/shell", "src/parts"];
export const FIX = "use UserError(template, values) from packages/util/say.ts (or add `// error-ok: <reason>` for an internal error)";
const SENTENCE = /(["'`])(?=[^"'`]*[A-Za-z]+ [A-Za-z])/; // a quoted string with at least two words

const walk = (d: string): string[] => readdirSync(d).flatMap((n) => {
  const p = `${d}/${n}`;
  if (n === "node_modules" || n === "test" || n === "tests" || n === "generated") return [];
  return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(n) && !/\.(test|spec|d)\.tsx?$/.test(n) ? [p] : [];
});

export function scan(file: string, src: string): Site[] {
  const lines = src.split("\n"), out: Site[] = [];
  const ok = (i: number) => /error-ok:/.test(lines[i]) || (i > 0 && /^\s*\/\/ error-ok:/.test(lines[i - 1]));
  lines.forEach((l, i) => {
    if (ok(i) || /^\s*(\/\/|\*|\/\*)/.test(l)) return;
    const raw = l.match(/throw new Error\(\s*(.*)/);
    if (raw && SENTENCE.test(raw[1])) out.push({ file, line: i + 1, kind: "raw" });
    if (/\/[^/\n]*\|[^/\n]*\/[gimsu]*\.test\(/.test(l) && SENTENCE.test(l.replace(/\/[^/\n]*\/[gimsu]*\.test\(/, ""))) out.push({ file, line: i + 1, kind: "collapsed" });
    const c = l.match(/\bcatch\s*(?:\((\w+)\))?\s*\{/);
    if (c) {
      let depth = 0, body = "";
      for (let j = i; j < Math.min(lines.length, i + 12); j++) {
        const t = j === i ? l.slice(l.indexOf(c[0]) + c[0].length - 1) : lines[j];
        body += t + "\n";
        depth += (t.match(/\{/g) ?? []).length - (t.match(/\}/g) ?? []).length;
        if (depth <= 0) break;
      }
      const uses = c[1] && new RegExp(`\\b${c[1]}\\b`).test(body);
      if (!uses && /\b(throw new (User)?Error|setError|error:|return)\b/.test(body) && SENTENCE.test(body) && !/error-ok:/.test(body)) out.push({ file, line: i + 1, kind: "masked" });
    }
  });
  return out;
}

export const survey = (roots = ROOTS): Site[] => roots.flatMap(walk).sort().flatMap((f) => scan(f, readFileSync(f, "utf8")));
export const counts = (s: Site[]) => ({ raw: s.filter((x) => x.kind === "raw").length, masked: s.filter((x) => x.kind === "masked").length, collapsed: s.filter((x) => x.kind === "collapsed").length });

if (process.argv[1]?.endsWith("error-taxonomy.mts")) {
  const sites = survey();
  const doc = { version: 1, counts: counts(sites), sites: sites.map((s) => `${s.file}:${s.line}:${s.kind}`) };
  if (process.argv.includes("--write")) writeFileSync("docs/error-taxonomy.json", JSON.stringify(doc, null, 1) + "\n");
  console.log(JSON.stringify(doc.counts));
}
