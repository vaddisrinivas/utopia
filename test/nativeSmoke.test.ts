import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

// scripts/native-smoke.sh against stand-ins for the simulator tools: what it calls a pass.
const root = mkdtempSync(join(tmpdir(), "smoke-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const run = (screen: string, inBody = true) => {
  const dir = mkdtempSync(join(root, "run-")), bin = join(dir, "bin"), app = join(dir, "U.app"), data = join(dir, "data");
  for (const d of [bin, app, join(data, "Documents/SQLite")]) mkdirSync(d, { recursive: true });
  writeFileSync(join(data, "Documents/SQLite/ExpoSQLiteStorage"), "");
  execFileSync("/usr/libexec/PlistBuddy", ["-c", "Add :CFBundleIdentifier string dev.example.app", join(app, "Info.plist")]);
  const stub = (name: string, body: string) => { writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`); chmodSync(join(bin, name), 0o755); };
  stub("xcrun", `echo "$@" >> "${dir}/calls"; case "$2" in get_app_container) echo "${data}";; io) : > "$5";; esac`);
  // tsv: a 1000px page with the header word at the top, and a word in the middle only when the app drew its body
  const word = (top: number, text: string) => `printf '5\\t1\\t1\\t1\\t1\\t1\\t0\\t${top}\\t50\\t20\\t90\\t${text}\\n'`;
  stub("tesseract", `case "$*" in *tsv) printf '1\\t1\\t0\\t0\\t0\\t0\\t0\\t0\\t400\\t1000\\t-1\\t\\n'; ${word(60, "Header")}; ${inBody ? word(500, "Today") : ":"};; *) echo '${screen}';; esac`);
  stub("idb", "exit 1");
  stub("sqlite3", "exit 0");
  stub("sleep", "exit 0");
  const r = spawnSync("bash", ["scripts/native-smoke.sh", "ios", app], { encoding: "utf8", env: { ...process.env, HOME: dir, SIM: "sim-1", PATH: `${bin}:${process.env.PATH}` } });
  return { ...r, calls: existsSync(join(dir, "calls")) ? readFileSync(join(dir, "calls"), "utf8") : "" };
};

describe.skipIf(process.platform !== "darwin")("native smoke on iOS", () => {
  it("passes when the apps show", () => expect(run("Food Today").status).toBe(0));
  it("fails when the system's question to open the link covers the app", () => {
    const r = run('Open in "Utopia"? Cancel Open');
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("FAIL ios my-day");
  });
  it("fails when the header shows and the app's body is empty", () => {
    const r = run("My Day", false);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("FAIL ios my-day: the app body is empty");
  });
  it("fails when Home, which no deep link to an app opens, is empty", () => {
    const r = run("Utopia", false);
    expect(r.status).toBe(1);
    expect(r.stdout).toContain("FAIL ios home: the app body is empty");
  });
  it("approves the link scheme on the simulator before the first link", () => {
    const calls = run("Food Today").calls.split("\n");
    const approved = calls.findIndex((c) => c.includes("schemeapproval") && c.includes("dev.example.app"));
    expect(approved).toBeGreaterThanOrEqual(0);
    expect(approved).toBeLessThan(calls.findIndex((c) => c.startsWith("simctl openurl")));
  });
});
