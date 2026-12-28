// The command-line scripts never write over, or delete, what someone made: keys, apps, converted files, worktrees. Each runs for real on made-up files in a throwaway folder.
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { keygen } from "@utopia/spec/sign";
import { freeId } from "../scripts/lib/catalog";

const root = resolve(__dirname, "..");
const temp = () => mkdtempSync(join(tmpdir(), "scripts-data-"));
const tsx = (cwd: string, script: string, args: string[], env: Record<string, string> = {}) => {
  const r = spawnSync(process.execPath, [createRequire(import.meta.url).resolve("tsx/cli"), "--tsconfig", join(root, "tsconfig.json"), join(root, script), ...args], { cwd, env: { ...process.env, VITEST: "", ...env }, encoding: "utf8" });
  return { code: r.status, out: r.stdout + r.stderr };
};

describe("registry.mts keygen", () => {
  it("never writes over a key that is there", () => {
    const at = temp(), key = join(at, "made-up.key");
    writeFileSync(key, "a made-up secret");
    expect(tsx(at, "scripts/registry.mts", ["keygen", key]).code).not.toBe(0);
    expect(readFileSync(key, "utf8")).toBe("a made-up secret");
    expect(tsx(at, "scripts/registry.mts", ["keygen", join(at, "new.key")]).code).toBe(0);
    expect(readFileSync(join(at, "new.key"), "utf8")).toMatch(/^[\w+/=]{40,}$/);
  }, 60_000);
});

describe("clean-merged.sh", () => {
  it("keeps a merged worktree that holds files git ignores, removes one with only build output, and lists each once", () => {
    const at = temp(), git = (...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "core.hooksPath=/dev/null", ...a], { cwd: at, encoding: "utf8" });
    git("init", "-q", "-b", "master");
    mkdirSync(join(at, "scripts"));
    cpSync(join(root, "scripts/clean-merged.sh"), join(at, "scripts/clean-merged.sh"));
    writeFileSync(join(at, ".gitignore"), "node_modules/\ndist/\n.env\nnotes/\nwt/\n*.note\n");
    git("add", ".");
    git("commit", "-q", "-m", "one");
    for (const n of ["built", "env", "notes", "many", "last"]) git("worktree", "add", "-q", "-b", n, `wt/${n}`);
    for (const f of ["built/node_modules/a.js", "built/dist/b.js", "notes/notes/plan.md"]) { mkdirSync(join(at, "wt", f, ".."), { recursive: true }); writeFileSync(join(at, "wt", f), "x"); }
    writeFileSync(join(at, "wt/env/.env"), "MADE_UP=1");
    for (let i = 0; i < 2000; i++) writeFileSync(join(at, "wt/many", `a-note-with-quite-a-long-name-${i}.note`), "x");
    const out = execFileSync("bash", [join(at, "scripts/clean-merged.sh"), "--apply"], { encoding: "utf8" });
    expect(readFileSync(join(at, "wt/env/.env"), "utf8")).toBe("MADE_UP=1");
    expect(existsSync(join(at, "wt/notes/notes/plan.md"))).toBe(true);
    expect(["built", "last"].map((n) => existsSync(join(at, "wt", n)))).toEqual([false, false]);
    expect(out.match(/^(remove|keep|prune) .*/gm)).toHaveLength(5);
    expect(readdirSync(join(at, "wt/many")).filter((f) => f.endsWith(".note"))).toHaveLength(2000);
    expect(out).toMatch(/keep .*\.env/);
  });
});

describe("make.mts", () => {
  it("a made app whose id is taken gets the next free one, never the other's file", () => {
    const there = ["habits", "habits-2"];
    expect(freeId("habits", (id) => there.includes(id))).toBe("habits-3");
    expect(freeId("water", (id) => there.includes(id))).toBe("water");
    expect(readFileSync(join(root, "scripts/make.mts"), "utf8")).toMatch(/freeId\([\s\S]*writeFileSync\(/);
  });
});

describe("yaml.mts", () => {
  it("never rewrites its source, nor a file that is there with other content", () => {
    const at = temp(), yaml = join(at, "x.utopia.yaml"), json = join(at, "x.utopia.json"), mine = "# my note\nname: X\n";
    writeFileSync(yaml, mine);
    tsx(at, "scripts/yaml.mts", ["--to", "yaml", yaml]);
    expect(readFileSync(yaml, "utf8")).toBe(mine);
    writeFileSync(json, '{"name":"Other"}');
    const r = tsx(at, "scripts/yaml.mts", [json]);
    expect(readFileSync(yaml, "utf8")).toBe(mine);
    expect(r).toMatchObject({ code: 1, out: expect.stringContaining("--force") });
    expect(tsx(at, "scripts/yaml.mts", ["--force", json]).code).toBe(0);
    expect(readFileSync(yaml, "utf8")).toContain("name: Other");
    expect(tsx(at, "scripts/yaml.mts", [json])).toMatchObject({ code: 0, out: expect.stringContaining("1 converted") }); // the same again is fine
  }, 60_000);
});

describe("publish.mts --rotate", () => {
  it("without the recovery key at its path nothing is swapped: the old key stays the key", () => {
    const at = temp(), key = join(at, "made-up.key"), made = keygen().secret;
    writeFileSync(join(at, "brand.json"), JSON.stringify({ repo: "someone/kitchen-pal" }));
    writeFileSync(key, made);
    const env = { UTOPIA_KEY: key, UTOPIA_RECOVERY_KEY: join(at, "not-mounted/recovery.key") };
    expect(tsx(at, "scripts/publish.mts", [join(at, "out"), "--rotate"], env).code).not.toBe(0);
    expect(readFileSync(key, "utf8")).toBe(made);
    expect(readdirSync(at).sort()).toEqual(["brand.json", "made-up.key"]);
  }, 60_000);
});

describe("sign.mts", () => {
  it("names an app it leaves out of the signed list", () => {
    const at = temp();
    writeFileSync(join(at, "bad.utopia.json"), '{"spec":"2","name":"Bad"}');
    expect(tsx(at, "scripts/sign.mts", ["repo.json", "bad.utopia.json"]).out).toMatch(/bad\.utopia\.json: left out: ./); // the key it makes is in the throwaway folder
  }, 60_000);
});

describe("device and app scripts", () => {
  it("a real phone keeps its own time zone: the parity run never sets one there", () => {
    const part = /if run parity; then\n[\s\S]*?\nfi\n/.exec(readFileSync(join(root, "scripts/devices/android.sh"), "utf8"))![0];
    const go = (phone: string) => execFileSync("bash", ["-c", `run() { :; }; zone() { echo "zone $1"; }; m() { echo "$1"; }; s() { :; }; check() { echo "failed $2"; }; ZONES="Asia/Kolkata America/New_York"; O_PHONE=${phone}; APP=x\n${part}`], { encoding: "utf8" }).trim().split("\n");
    expect(go("R5CMADEUP")).toEqual(["parity-here"]);
    expect(go("")).toEqual(["zone Asia/Kolkata", "parity-Asia-Kolkata", "zone America/New_York", "parity-America-New_York"]);
  });
  it("a Mac launcher for an app named with & and < has a valid plist", () => {
    const at = temp();
    execFileSync("sh", [join(root, "scripts/mac-child.sh"), "Tip & <Split>", "tip", join(at, "no-icon.png"), at], { stdio: "pipe" });
    expect(readFileSync(join(at, "Tip & <Split>.app/Contents/Info.plist"), "utf8").match(/<string>Tip &amp; &lt;Split&gt;<\/string>/g)).toHaveLength(2);
  });
  it("car-check.mts never runs on a real device", () => {
    expect(tsx(root, "scripts/car-check.mts", ["--serial", "R5CMADEUP"])).toMatchObject({ code: 2, out: expect.stringContaining("not an emulator") });
  }, 60_000);
  it("pages.mjs keeps a $ in the app's name as it is", () => {
    const at = temp(), dist = join(at, "dist");
    mkdirSync(dist);
    writeFileSync(join(at, "brand.json"), JSON.stringify({ name: "Pay $& $$5", domain: "" }));
    writeFileSync(join(dist, "index.html"), "<html><head><title>x</title></head><body></body></html>");
    spawnSync(process.execPath, [join(root, "scripts/pages.mjs"), dist], { cwd: at });
    expect(readFileSync(join(dist, "settings.html"), "utf8")).toContain("in Pay $&amp; $$5.");
  });
  it("release-android.sh keeps the last signed files when a build fails, and moves only this name's to the Trash after a good one", () => {
    const at = temp(), out = join(at, "dist-native/android"), bin = join(at, "android/app/build/outputs/apk/release");
    for (const d of ["scripts", "bin", "home", "dist-native/android", "android/app"]) mkdirSync(join(at, d), { recursive: true });
    cpSync(join(root, "scripts/release-android.sh"), join(at, "scripts/release-android.sh"));
    writeFileSync(join(at, "app.json"), JSON.stringify({ expo: { version: "1.0.0", android: { versionCode: 1 } } }));
    writeFileSync(join(at, "brand.json"), '{"name":"Mine"}');
    writeFileSync(join(at, "made-up.jks"), "x");
    writeFileSync(join(at, "android/app/build.gradle"), '  versionName "1.0.0"\n  versionCode 1\n');
    for (const f of ["Mine.apk", "Mine.aab", "Other.apk"]) writeFileSync(join(out, f), "old");
    const go = (gradle: string) => (writeFileSync(join(at, "android/gradlew"), `#!/bin/sh\n${gradle}\n`, { mode: 0o755 }), spawnSync("sh", [join(at, "scripts/release-android.sh")], { encoding: "utf8", env: { ...process.env, HOME: join(at, "home"), ANDROID_KEYSTORE: join(at, "made-up.jks"), ANDROID_KEYSTORE_PASSWORD: "made-up", ANDROID_KEY_ALIAS: "a" } }).status);
    expect([go("exit 1"), readdirSync(out).sort()]).toEqual([1, ["Mine.aab", "Mine.apk", "Other.apk"]]);
    expect(go(`mkdir -p ${bin} && echo new > ${bin}/app.apk`)).toBe(0);
    expect(readdirSync(out).sort()).toEqual(["Mine.apk", "Other.apk", "SHA256SUMS"]); // no .aab from this build
    expect(readFileSync(join(out, "Mine.apk"), "utf8")).toBe("new\n");
    expect(readdirSync(join(at, "home/.Trash")).flatMap((d) => readdirSync(join(at, "home/.Trash", d))).sort()).toEqual(["Mine.aab", "Mine.apk"]);
  });
});
