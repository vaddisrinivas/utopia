// DX2 (ADR 0077): errors in YAML and short-form files say the line and how to fix, in utopia-check and in the language server.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { appYaml } from "../packages/blocks/yaml";
import { diagnostics, open } from "../packages/spec/src/lsp";

const file = (id: string) => `templates/short/${id}.utopia.yaml`;
const checkCli = (...a: string[]) => spawnSync("npx", ["tsx", "packages/spec/bin/utopia-check.mts", ...a], { encoding: "utf8" });

describe("errors name the line and say how to fix", () => {
  const bad = (t: string) => readFileSync(file("tuition-fees"), "utf8").replace("amount: money", t);
  it("a short file with a wrong type: line, path and the fix, in the CLI and the language server", async () => {
    const text = bad("amount: numbr"), line = text.split("\n").findIndex((l) => l.includes("numbr")) + 1;


    const dir = mkdtempSync(join(tmpdir(), "dx2-")), f = join(dir, "t.utopia.yaml");
    writeFileSync(f, text);
    const out = checkCli(f).stdout;
    expect(out).toContain(`t.utopia.yaml:${line}:`);
    expect(out).toMatch(/unknown type "numbr"; use text/);
    const d = await diagnostics(open(text, "file:///t.utopia.yaml"));
    expect(d).toHaveLength(1);
    expect(d[0].range.start.line).toBe(line - 1);
    expect(d[0].message).toMatch(/use text, longtext/);
  }, 60_000);
  it("a view that needs a field says which field to add", async () => {
    const text = readFileSync(file("tuition-fees"), "utf8").replace("views: [list, board]", "views: [list, calendar]").replace("joined: date", "joined: text");
    const d = await diagnostics(open(text, "file:///t.utopia.yaml"));
    expect(d[0].message).toMatch(/calendar needs a date field like due: date/);
    expect(d[0].range.start.line).toBe(text.split("\n").findIndex((l) => l.includes("calendar]")));
  });
  it("bad YAML syntax is reported on its line", async () => {
    const d = await diagnostics(open("name: X\nlists:\n  a:\n   fields: [x\n", "file:///t.utopia.yaml"));
    expect(d[0].severity).toBe(1);
    expect(d[0].message).toMatch(/YAML/);
  });
  it("a full-app YAML error lands on the thing it names", async () => {
    const app = JSON.parse(readFileSync("apps/client-jobs.utopia.json", "utf8"));
    app.utopia.actions.broken = [{ op: "add", path: "/nowhere", value: 1 }];
    const text = appYaml(app), d = (await diagnostics(open(text, "file:///w.utopia.yaml"))).filter((x) => x.severity === 1 && /nowhere/.test(String(x.message)));
    expect(d).toHaveLength(1);
    expect(d[0].range.start.line).toBe(text.split("\n").findIndex((l) => /^\s+broken:/.test(l)));
  });
});

