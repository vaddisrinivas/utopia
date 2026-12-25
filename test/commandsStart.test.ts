// The package.json commands a person (or their agent) types start, and say how to use them. Only --help is run: nothing is written, served or sent.
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const run = (args: string[]) => {
  const env = { ...process.env, OPENAI_API_KEY: "" };
  const r = spawnSync("npm", ["run", "-s", ...args], { encoding: "utf8", env, timeout: 90000 });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
};

describe("commands start and print their help", () => {
  it.each(["utopia", "make", "new", "check-app", "dev", "test:app", "format:app"])("npm run %s -- --help", (name) => {
    const r = run([name, "--", "--help"]);
    expect(r.out).toMatch(/usage|utopia:/i);
    expect(r.out).not.toMatch(/ERR_|Error:|\n\s+at /);
    expect(r.code).toBe(0);
  }, 120000);
  it("check-app names a file that does not exist", () => {
    const r = run(["check-app", "--", "nope.utopia.json"]);
    expect(r.out).toContain("no such file: nope.utopia.json");
    expect(r.code).toBe(1);
  }, 120000);
});
