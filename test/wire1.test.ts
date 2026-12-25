// @no-shell
// WIRE1: agent Run transport carries a capability token the runner queue accepts; seed agents name tools that exist.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { runAgent, sendExec, toolsOf } from "@utopia/runner/agents";
import { makeLedger } from "@utopia/runner/runs";

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
const read = (f: string) => readFileSync(new URL(`../apps/${f}.utopia.json`, import.meta.url), "utf8");

describe("agent Run transport", () => {
  it("sends the tool as a job with a token for that tool, and the ledger records it", async () => {
    const sent: { cap: string; token?: string }[] = [];
    const exec = sendExec(async (j) => (sent.push(j), "k1"), (cap) => `tok:${cap}`);
    const r = await runAgent({ name: "Digest", grants: "notes.summarize", calls: 3, on: true }, {}, { ledger: makeLedger(mem()), exec });
    expect(sent).toEqual([{ cap: "notes.summarize", args: {}, token: "tok:notes.summarize" }]);
    expect(r.ok).toBe(true);
    expect(r.text).toContain("k1");
  });
});

describe("seed agents name real tools", () => {
  it("every exact grant in Agents Studio's seed agents is an action of that app", () => {
    const seed = JSON.parse(read("agents-studio")).messages[0].createSurface.dataModel.agents as { grants: string }[];
    for (const a of seed) for (const t of toolsOf({ name: "x", grants: a.grants })) {
      const [app, action] = t.split(".");
      expect(read(app), t).toContain(`"${action}":`);
    }
  });
});
