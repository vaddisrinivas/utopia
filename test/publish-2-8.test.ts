import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** Contract: `release-android.sh --dry-run` prints `dry-run: <key> <value>` lines and builds nothing. */
type DryRunKey = "keystore" | "alias" | "tasks" | "out" | "signed";

const run = (env: Record<string, string>) => {
  const r = spawnSync("sh", ["scripts/release-android.sh", "--dry-run"], { env: { PATH: process.env.PATH ?? "", NODE_ENV: "test", ...env }, encoding: "utf8" });
  const got = Object.fromEntries((r.stdout.match(/^dry-run: .*$/gm) ?? []).map((l) => l.slice(9).split(/ (.*)/s).slice(0, 2))) as Partial<Record<DryRunKey, string>>;
  return { status: r.status, got, err: r.stderr };
};

describe("android dry run", () => {
  it("reports the plan with a keystore, builds nothing", () => {
    const ks = join(mkdtempSync(join(tmpdir(), "k04-")), "u.jks");
    writeFileSync(ks, "x");
    const { status, got } = run({ ANDROID_KEYSTORE: ks, ANDROID_KEYSTORE_PASSWORD: "p", ANDROID_KEY_ALIAS: "up" });
    expect(status).toBe(0);
    expect(got).toMatchObject({ alias: "up", tasks: "bundleRelease assembleRelease", signed: "yes" });
    expect(got.out).toMatch(/dist-native\/android\/.+\.apk/);
  });
  it("without a keystore still exits 0 and says unsigned, never the debug key", () => {
    const { status, got } = run({});
    expect(status).toBe(0);
    expect(got.signed).toBe("no (set ANDROID_KEYSTORE; never the debug key)");
  });
  it("never prints the password", () => {
    const ks = join(mkdtempSync(join(tmpdir(), "k04-")), "u.jks");
    writeFileSync(ks, "x");
    const r = spawnSync("sh", ["scripts/release-android.sh", "--dry-run"], { env: { PATH: process.env.PATH ?? "", NODE_ENV: "test", ANDROID_KEYSTORE: ks, ANDROID_KEYSTORE_PASSWORD: "s3cretpw", ANDROID_KEY_ALIAS: "a" }, encoding: "utf8" });
    expect(r.stdout + r.stderr).not.toContain("s3cretpw");
  });
});

describe("docs", () => {
  const doc = readFileSync("docs/guide/install-devices.md", "utf8");
  it("names every no-account path", () => {
    for (const w of ["Obtainium", "F-Droid", "Add to Home Screen", "SideStore"]) expect(doc).toContain(w);
  });
  it("lists what the iPhone web app cannot do", () => expect(doc).toMatch(/PWA cannot/i));
});
