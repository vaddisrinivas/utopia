// H070: the examples in the docs cannot rot. Every ```json block in docs/ that is a whole app file, a connector or a theme pack is
// checked the way Utopia checks the real thing, so a doc that shows a format the code no longer accepts fails CI.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkV1 as check } from "./support/v1";
import { connectorProblems } from "../packages/runtime/connector";
import { themePackProblems } from "../src/renderer/theme";

const md = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(`${d}/${f}`).isDirectory() ? md(`${d}/${f}`) : f.endsWith(".md") ? [`${d}/${f}`] : []));
const blocks = md("docs").flatMap((f) => [...readFileSync(f, "utf8").matchAll(/```json\n([\s\S]*?)```/g)].map((m) => ({ f, text: m[1] })));
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

describe("docs examples", () => {
  const seen = { app: 0, connector: 0, theme: 0 };
  const problems: string[] = [];
  for (const { f, text } of blocks) {
    let v: unknown;
    try { v = JSON.parse(text); } catch { continue; } // fragments with "…" are not whole files
    if (!isObj(v)) continue;
    if (isObj(v.utopia) && Array.isArray(v.messages)) { seen.app++; for (const e of check(v).filter((e) => !/references missing component/.test(e))) problems.push(`${f}: app: ${e}`); } // the reference shows the first components of a longer app: its missing ones are not an error
    else if (typeof v.base === "string" && isObj(v.ops)) { seen.connector++; for (const e of connectorProblems(v)) problems.push(`${f}: connector: ${e}`); }
    else if (typeof v.name === "string" && (isObj(v.dark) || isObj(v.light)) && typeof v.id === "string") { seen.theme++; for (const e of themePackProblems(v)) problems.push(`${f}: theme: ${e}`); }
  }
  it("every whole app, connector and theme pack shown in the docs is valid", () => {
    expect(problems).toEqual([]);
  });
  it("finds examples to check (so the test cannot pass by matching nothing)", () => {
    expect(seen.app + seen.connector + seen.theme).toBeGreaterThan(0);
  });
});
