// @no-shell
// The code blocks in the guides cannot rot: every JSON block parses; a whole app file passes validate() and its own examples/tests;
// a fragment (a few data-model or logic keys) is merged into a small valid app and must still pass check(); a connector or brand fragment goes through its own checker;
// every YAML block parses; every command names an npm script or a file that exists. Add a block to a guide and it is covered here.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { connectorProblems } from "@utopia/runtime/connector";
import { check } from "@utopia/runtime/package";
// @ts-expect-error tsx-only script path
import { runCases, validate } from "../scripts/devkit.mts";

type Block = { file: string; lang: string; text: string; n: number };
const DIRS = ["docs/guide", "docs/developer", "docs/contributor", "docs/maintainer"];
const blocks: Block[] = DIRS.flatMap((d) => readdirSync(d).filter((f) => f.endsWith(".md")).flatMap((f) => {
  const file = `${d}/${f}`;
  return [...readFileSync(file, "utf8").matchAll(/^```(\w*)\n([\s\S]*?)^```/gm)].map((m, n) => ({ file, lang: m[1], text: m[2], n }));
}));
const of = (...langs: string[]) => blocks.filter((b) => langs.includes(b.lang));
const name = (b: Block) => `${b.file} block ${b.n + 1}`;
/** A JSON block is a value, or the inside of an object (`"lists": {…}, "model": {…}`). */
const json = (b: Block): any => { const t = b.text.trim(); return JSON.parse(/^[{[]/.test(t) ? t : `{${t.replace(/,\s*$/, "")}}`); };
const app = JSON.parse(readFileSync("docs/guide/first-app.md", "utf8").match(/```json\n([\s\S]*?)```/)![1]);
const scripts = Object.keys(JSON.parse(readFileSync("package.json", "utf8")).scripts);
const UTOPIA_KEYS = new Set(["lists", "model", "functions", "types", "accepts", "strings", "checks", "computed", "shares"]);

describe("the guides' code blocks", () => {
  it("there are blocks to check", () => expect(blocks.length).toBeGreaterThan(30));

  describe.each(of("json").map((b) => [name(b), b] as const))("%s", (_, b) => {
    const v = json(b), whole = v?.utopia && v?.messages, fragment = !Array.isArray(v) && Object.keys(v).length && Object.keys(v).every((k) => UTOPIA_KEYS.has(k));
    it("is JSON", () => expect(v).toBeTruthy());
    it.runIf(whole)("is an app file that passes the checks and its own examples and tests", async () => {
      expect(validate(v).errors).toEqual([]);
      const { results, failed } = await runCases(v);
      expect(results.filter((r: { ok: boolean }) => !r.ok), "failing cases").toEqual([]);
      expect(failed).toBe(false);
    });
    it.runIf(fragment)("fits into an app that still passes check()", () => {
      const lists = { ...app.utopia.lists, ...v.lists }; // a model entry names a list: declare each one that is missing, as check() asks
      for (const k of Object.keys(v.model ?? {})) lists[k] ??= { name: "text" };
      expect(check({ ...app, utopia: { ...app.utopia, ...v, lists } })).toEqual([]);
    });
    it.runIf(v?.examples || v?.tests)("is a list of named examples and tests, as scripts/devkit.mts reads them", () => {
      for (const t of [...(v.examples ?? []), ...(v.tests ?? [])]) expect(typeof t.name).toBe("string");
      for (const t of v.tests ?? []) expect(Array.isArray(t.run) && t.expect && typeof t.expect === "object").toBe(true);
    });
    it.runIf(v?.transport || (v?.base && v?.id))("is a connector the checker accepts", () => expect(connectorProblems(v)).toEqual([]));
  });

  it.each(of("yaml").map((b) => [name(b), b] as const))("%s parses as YAML", (_, b) => expect(parse(b.text)).toBeTruthy());

  it.each(of("bash", "sh").flatMap((b) => b.text.split("\n").map((l) => l.replace(/#.*$/, "").trim()).filter(Boolean).map((l) => [`${name(b)}: ${l}`, l] as const)))("%s", (_, line) => {
    for (const [, s] of line.matchAll(/\bnpm run (?:-s )?([\w:.-]+)/g)) expect(scripts, `npm run ${s}`).toContain(s);
    for (const [, f] of line.matchAll(/(?:^|\s)(?:node|bash|sh|tsx|npx tsx)\s+(\.?\/?[\w./-]+\.(?:mts|mjs|sh))/g)) expect(existsSync(f), `${f} exists`).toBe(true);
    const direct = /^(?:[A-Z_]+=\S+\s+)*(scripts\/[\w./-]+\.sh)/.exec(line)?.[1];
    if (direct) expect(existsSync(direct), `${direct} exists`).toBe(true);
  });
});
