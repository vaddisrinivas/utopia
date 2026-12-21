import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain-node script
import { FIX, scan, survey } from "../scripts/error-taxonomy.mts";

type Site = { file: string; line: number; kind: string };
const base: { sites: string[] } = JSON.parse(readFileSync("docs/error-taxonomy.json", "utf8"));
// Sites are keyed file+kind with a count, so unrelated edits that shift line numbers do not fail the guard.
const key = (s: string) => s.replace(/:\d+:/, ":");
const tally = (a: string[]) => a.reduce<Record<string, number>>((m, s) => ((m[key(s)] = (m[key(s)] ?? 0) + 1), m), {});

describe("error taxonomy", () => {
  it("classifies raw, masked and collapsed sites and honours error-ok", () => {
    expect(scan("a.ts", 'throw new Error("Could not load the file");').map((s: Site) => s.kind)).toEqual(["raw"]);
    expect(scan("a.ts", 'throw new Error("bad_id");')).toEqual([]);
    expect(scan("a.ts", 'throw new Error("Could not load it"); // error-ok: internal')).toEqual([]);
    expect(scan("a.ts", 'try { f(); } catch (e) { throw new Error("Something went wrong here"); }').map((s: Site) => s.kind)).toEqual(["raw", "masked"]);
    expect(scan("a.ts", 'try { f(); } catch (e) { return String(e); }')).toEqual([]);
    expect(scan("a.ts", 'if (/timeout|refused/i.test(m)) return "The server is not reachable";').map((s: Site) => s.kind)).toEqual(["collapsed"]);
  });
  it("the baseline only shrinks", () => {
    const all: string[] = survey().map((s: Site) => `${s.file}:${s.line}:${s.kind}`);
    const now = tally(all), was = tally(base.sites);
    const added = Object.keys(now).filter((k) => now[k] > (was[k] ?? 0));
    expect(added.map((k) => `${all.filter((a) => key(a) === k).join(" ")} new: ${FIX}`)).toEqual([]);
  });
});
