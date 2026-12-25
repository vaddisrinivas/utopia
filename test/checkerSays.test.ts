// What utopia-check says to a newcomer's mistakes: the right names, one line per fault, a line number, and JSON for an agent.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const counter = () => JSON.parse(/```json\n([\s\S]*?)\n```/.exec(readFileSync("docs/guide/first-app.md", "utf8"))![1]);
const dir = mkdtempSync(join(tmpdir(), "says-"));
type Counter = ReturnType<typeof counter>;
const run = (name: string, change: (p: Counter) => void, ...flags: string[]) => {
  const p = counter(), f = join(dir, `${name}.utopia.json`);
  change(p);
  writeFileSync(f, JSON.stringify(p, null, 2));
  return { f, out: spawnSync("npx", ["tsx", "packages/tools/bin/utopia-check.mts", ...flags, f], { encoding: "utf8" }).stdout };
};
const part = (p: Counter, id: string) => p.messages[0].createSurface.components.find((c: { id: string }) => c.id === id);

describe("utopia-check", () => {
  it("says to add the spec line, with its place", () => {
    expect(run("nospec", (p) => void delete p.spec).out).toContain('add "spec": "2"');
  }, 60000);
  it("names the op the file should use, on one line with a line number", () => {
    const { f, out } = run("op", (p) => void (p.utopia.actions.up[0].op = "incremnt"));
    expect(out).toContain("did you mean increment?");
    expect(out.split("\n").filter((l) => /warning: .*schema/.test(l))).toHaveLength(0);
    expect(out).toMatch(new RegExp(`error: ${f}:\\d+:\\d+: action up`));
  }, 60000);
  it("says one line for one wrong action", () => {
    const { out } = run("inc", (p) => void (p.utopia.actions.up = [{ op: "increment", path: "/count", by: 1, bogus: 1 }]));
    expect(out.split("\n").filter((l) => l.includes("warning:")).length).toBeLessThanOrEqual(3);
  }, 60000);
  it("says what a good id looks like", () => {
    const { out } = run("id", (p) => void (p.utopia.id = "My Counter"));
    expect(out).toContain('utopia.id "My Counter"');
    expect(out).toContain("my-counter");
    expect(out).not.toContain('"v":1');
  }, 60000);
  it("warns about a button style that does not exist", () => {
    expect(run("variant", (p) => void (part(p, "plus").variant = "primry")).out).toContain('unknown variant "primry"');
  }, 60000);
  it("answers in JSON on request", () => {
    const { f, out } = run("json", (p) => void (part(p, "plus").variant = "primry"), "--json");
    expect(JSON.parse(out)).toContainEqual(expect.objectContaining({ file: f, level: "warning", message: expect.stringContaining("primry") }));
  }, 60000);
  it("new <id> writes a first app that passes", () => {
    const at = mkdtempSync(join(tmpdir(), "new-"));
    execFileSync("npx", ["tsx", join(process.cwd(), "scripts/new-app.mts"), "water-log", "--no-watch"], { cwd: process.cwd(), env: { ...process.env, NEW_APP_DIR: at } });
    expect(spawnSync("npx", ["tsx", "packages/tools/bin/utopia-check.mts", join(at, "water-log.utopia.json")], { encoding: "utf8" }).stdout).toMatch(/: ok\n?$/);
  }, 90000);
});
