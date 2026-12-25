// A static guard for the owner's rule (no data loss, ever): a call that deletes or overwrites a person's apps or data must keep the old version first (library.keep, History),
// record the conflict (crdt.record / crdt.lost) or take a snapshot (before(), makeBackup), within the lines above it, or say so on the line with `// kept: <how>`.
// A call that does none of these is "uncovered". The ones that exist today are counted per file in test/no-silent-loss.baseline.json (each with a reason there);
// the count may only go down. A new uncovered call fails here: keep the old version, or argue it into the baseline in review.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** Deleting or overwriting helpers: what removes an app, replaces the library, restores over data, or removes a stored app, data or history key. */
const DANGER = /\blibrary\.(remove|apply|restore)\(|(?<!const )\bdropData\(|removeItem\(`utopia:(data|pkg|history|apps)\b|(?<!function )\bresetData\(|\bwrite\(`utopia:(data|history):\$\{[^}]+\}`, (null|undefined|\{\})\)/;
const KEEPS = /library\.keep\(|crdt\.(record|lost)\(|\bbefore\(|makeBackup\(|library\.history|\/\/ kept:|undo/;
const WINDOW = 25;

const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) && !/\.gen\.ts$|\.d\.ts$/.test(f) ? [p] : []; });
/** Calls (file:line) with a danger and no keep above them. */
export const uncovered = (text: string) => text.split("\n").flatMap((line, i, all) => (DANGER.test(line) && !/^\s*(\/\/|\*)/.test(line) && !KEEPS.test(all.slice(Math.max(0, i - WINDOW), i + 1).join("\n")) ? [i + 1] : []));

const baseline = JSON.parse(readFileSync("test/no-silent-loss.baseline.json", "utf8")) as Record<string, { count: number; why: string }>;
const found = Object.fromEntries(["src", "packages"].flatMap(files).flatMap((f) => { const n = uncovered(readFileSync(f, "utf8")); return n.length ? [[f, n]] : []; }));

describe("no silent loss", () => {
  it("sees an uncovered delete, and lets a kept one through", () => {
    expect(uncovered("function a() {\n  library.remove(id);\n}")).toEqual([2]);
    expect(uncovered("function a() {\n  library.keep(id, 'x');\n  library.remove(id);\n}")).toEqual([]);
    expect(uncovered("ls().removeItem(`utopia:data:${id}`); // kept: History holds it")).toEqual([]);
    expect(uncovered("  // library.remove(id) is how it was done")).toEqual([]);
  });
  it.each(Object.keys(found))("%s: no new delete or overwrite without a kept version", (f) => {
    expect(baseline[f], `${f} has ${found[f].length} uncovered call(s) (lines ${found[f].join(", ")}): keep the old version first (library.keep), record the conflict, or mark the line \`// kept: <how>\``).toBeTruthy();
    expect(found[f].length, `${f}: more uncovered calls than the baseline (lines ${found[f].join(", ")})`).toBeLessThanOrEqual(baseline[f].count);
  });
  it("the baseline only lists files that still need it", () => {
    for (const f of Object.keys(baseline)) expect(found[f]?.length ?? 0, `${f}: fewer uncovered calls now: lower its count in the baseline`).toBe(baseline[f].count);
  });
});
