// What ends by itself is said in time (ADR 0203): the nightly check, against a site served by a stubbed curl.
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { parse } from "yaml";

const live = parse(readFileSync(".github/workflows/nightly-quality.yml", "utf8")).jobs.live as { permissions: object; steps: { name?: string; run?: string }[] };
const step = live.steps.find((s) => s.name === "Live site")!.run!;
let dir = "";
/** The site with a yearly certificate of `days`; an address ending in `gone` answers nothing. Returns the job's summary: empty when it passed. */
const probe = (days: number, gone = "/none") => {
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-subj", "/CN=test", "-days", String(days), "-keyout", "k.pem", "-out", "c.pem"], { cwd: dir, stdio: "pipe" });
  writeFileSync(join(dir, "served"), `--b\r\ncontent-type: application/json\r\n\r\n{}\r\n--b\r\n\r\n${readFileSync(join(dir, "c.pem"), "utf8")}\r\n--b--\r\n`);
  writeFileSync(join(dir, "bin/curl"), `#!/bin/bash
out=/dev/stdout; url=; while [ $# -gt 0 ]; do case "$1" in -o) out=$2; shift;; --max-time) shift;; -*) ;; *) url=$1;; esac; shift; done
case "$url" in *${gone}) exit 22;; */updates/*) cat served >"$out";; */toolpack/index.json) echo '{"families":{"a":{"file":"a.js"}},"signature":{}}' >"$out";; esac
`, { mode: 0o755 });
  writeFileSync(join(dir, "summary"), "");
  const r = spawnSync("bash", ["-e", "-c", step], { cwd: dir, encoding: "utf8", env: { ...process.env, PATH: `${join(dir, "bin")}:${process.env.PATH}`, GITHUB_REPOSITORY: "o/r", GITHUB_STEP_SUMMARY: join(dir, "summary"), RELAY_URL: "" } });
  const said = readFileSync(join(dir, "summary"), "utf8").replace("### The live site needs attention\n", "");
  expect(r.status, r.stderr).toBe(said ? 1 : 0); expect(r.stdout).toBe(said.replace(/^- /gm, "::error::"));
  return said;
};
beforeAll(() => { dir = mkdtempSync(join(tmpdir(), "probe-")); for (const d of ["bin", "scripts"]) mkdirSync(join(dir, d)); for (const f of ["brand.json", "scripts/live-check.sh"]) copyFileSync(f, join(dir, f)); });
afterAll(() => rmSync(dir, { recursive: true, force: true }));

it("runs by itself every night, and may only read: it posts nothing on GitHub", () => {
  const nightly = parse(readFileSync(".github/workflows/nightly-quality.yml", "utf8"));
  expect(nightly.on.schedule).toHaveLength(1);
  expect(nightly.permissions).toEqual({ contents: "read" }); expect(live.permissions).toEqual({ contents: "read" });
  expect(step + readFileSync("scripts/live-check.sh", "utf8")).not.toMatch(/\bgh\b|GH_TOKEN/);
  const byHand = parse(readFileSync(".github/workflows/synthetic.yml", "utf8")); expect(Object.keys(byHand.on)).toEqual(["workflow_dispatch"]);
});
it("is silent while everything a new install needs is there", () => expect(probe(200)).toBe(""));
it("says it when the yearly certificate has under 90 days left", () => expect(probe(80)).toMatch(/updates\/ios-1 has less than 90 days left \(notAfter=[\s\S]*android-1 has less/));
it("says it when the phones' updates or the Mac's list are gone", () => {
  expect(probe(200, "/updates/android-1")).toMatch(/^- the phones' updates \S+android-1 are unreachable[^\n]*\n$/);
  expect(probe(200, "/site.json")).toMatch(/^- the Mac app's signed list [^\n]*\n$/);
});
