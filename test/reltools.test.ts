// The release and lane scripts, each run for real in a throwaway repository: nothing here reaches a remote that is not a folder beside it.
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { plan } from "../scripts/check-pr.mjs";
// @ts-expect-error tsx-only script path
import { grew } from "../scripts/size-code.mts";

const HERE = resolve(__dirname, "..");
let d = "", env = process.env;
const put = (f: string, text: string, exe = false) => { mkdirSync(dirname(join(d, f)), { recursive: true }); writeFileSync(join(d, f), text); if (exe) chmodSync(join(d, f), 0o755); };
const copy = (f: string) => { mkdirSync(dirname(join(d, f)), { recursive: true }); copyFileSync(join(HERE, f), join(d, f)); };
const git = (...a: string[]) => execFileSync("git", a, { cwd: d, env, encoding: "utf8", stdio: "pipe" }).trim();
const sh = (script: string) => spawnSync("bash", ["-c", script], { cwd: d, env, encoding: "utf8" });
const commit = (m: string) => { git("add", "-A"); git("commit", "-qm", m); };
beforeEach(() => {
  d = mkdtempSync(join(tmpdir(), "reltools-"));
  env = { ...process.env, HOME: join(d, ".home"), PATH: `${join(d, ".bin")}:${process.env.PATH}`, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
  put(".gitignore", ".home/\n.bin/\n");
  git("init", "-qb", "master");
});
afterEach(() => rmSync(d, { recursive: true, force: true }));

describe("check:pr", () => {
  it.each(["desktop/a.swift", "modules/x/A.kt", "plugins/p.js", "games/g/main.js"])("%s is not docs", (f) => expect(plan([f])[0][0]).not.toBe("docs-only"));
  it("docs are docs", () => expect(plan(["docs/a.md", "README.md"])[0][0]).toBe("docs-only"));
});

it("staging keeps the files that exist when one path in the list does not", () => {
  put("a/x", "1"); commit("base"); put("a/x", "2"); put("a/new", "n");
  expect(sh(`. ${HERE}/scripts/gate-steps.sh; git_add_present . a gen/missing.ts`).status).toBe(0);
  expect(git("diff", "--cached", "--name-only")).toBe("a/new\na/x");
});

it("merge-lane does not restart the count of merges at every call", () => {
  copy("scripts/merge-lane.sh"); put("scripts/lane.sh", "#!/bin/sh\nexit 1\n", true); put(".bin/npx", "#!/bin/sh\necho NOT MERGED\n", true); commit("base");
  put(".home/.cache/utopia-batch/count", "7\n");
  sh("bash scripts/merge-lane.sh X1 title");
  expect(readFileSync(join(d, ".home/.cache/utopia-batch/count"), "utf8")).toBe("7\n");
});

it("the tools are laid over a lane for one command, which then sees a removed kit export, and are taken away again", () => {
  put("packages/tools/kit.ts", "export const tool = 1;\n"); commit("base");
  git("checkout", "-qb", "tools"); put("packages/tools/a.ts", 'import { tool } from "./kit";\n'); put("test/tools.test.ts", "\n"); commit("tools"); git("checkout", "-q", "master");
  const needs = `. ${HERE}/scripts/gate-steps.sh; gate_with_tools tools sh -c 'n=$(sed -n "s/.*{ \\(.*\\) }.*/\\1/p" packages/tools/a.ts); grep -q "export const $n " packages/tools/kit.ts'`;
  expect(sh(needs).status).toBe(0);
  put("packages/tools/kit.ts", "export const other = 1;\n");
  expect(sh(needs).status).toBe(1);
  expect(["packages/tools/a.ts", "packages/tools/catalog.json", "test"].filter((f) => existsSync(join(d, f)))).toEqual([]);
});

describe("the snapshot push", () => {
  const remote = () => { put("a", "1"); commit("base"); execFileSync("git", ["init", "-q", "--bare", join(d, ".home/r.git")], { env }); git("remote", "add", "origin", join(d, ".home/r.git")); return git("rev-parse", "HEAD"); };
  const push = (c: string) => sh(`set -euo pipefail; . ${HERE}/scripts/mirror-flags.sh; push_snapshot ${c}`);
  const fakeGit = () => put(".bin/git", `#!/bin/sh\nPATH=\${PATH#*:}\ncase " $* " in *" push "*) echo "$*" >> "${d}/.home/push"; git "$@"; exit 1;; esac\nexec git "$@"\n`, true);
  it("is not called failed when the remote took it, and sets HTTP/1.1 and the buffer on that command only", () => {
    const c = remote(); fakeGit();
    const r = push(c);
    expect(r.status, r.stderr).toBe(0);
    expect(readFileSync(join(d, ".home/push"), "utf8")).toContain("-c http.version=HTTP/1.1 -c http.postBuffer=524288000 push");
    expect(sh("git config --get http.version").stdout).toBe("");
  });
  it("fails when the remote does not have the commit", () => { const c = remote(); rmSync(join(d, ".home/r.git"), { recursive: true }); expect(push(c).status).not.toBe(0); });
  it("the mirror's exit trap leaves the exit code alone", () => {
    const trap = readFileSync(join(HERE, "scripts/mirror.sh"), "utf8").match(/trap '(kill[^']*)' EXIT/)![1];
    expect(sh(`set -euo pipefail; W=$(mktemp -d); trap '${trap}' EXIT; exit 0`).status).toBe(0);
  });
});

it.each([["another version", "6", "1.0.0", ""], ["the device check's debug build", "7", "2.0.0", "made by scripts/devices/android.sh"]])("an android/ folder of %s is moved aside, kept, and made again", (_, code, version, mark) => {
  if (mark) put("android/.utopia-parity", mark); // REL-7
  copy("scripts/release-android.sh");
  put("app.json", JSON.stringify({ expo: { version: "2.0.0", android: { versionCode: 7 } } })); put("brand.json", '{"name":"App"}'); put("key.jks", "k");
  put("android/app/build.gradle", `    versionCode ${code}\n    versionName "${version}"\n`); put("android/mine.txt", "kept");
  put(".bin/npx", `#!/bin/sh\nmkdir -p android/app\nprintf '    versionCode 7\\n    versionName "2.0.0"\\n' > android/app/build.gradle\nprintf '#!/bin/sh\\nmkdir -p app/build/outputs/apk/release; echo a > app/build/outputs/apk/release/app-release.apk\\n' > android/gradlew; chmod +x android/gradlew\n`, true);
  Object.assign(env, { ANDROID_KEYSTORE: join(d, "key.jks"), ANDROID_KEYSTORE_PASSWORD: "x", ANDROID_KEY_ALIAS: "a" });
  const r = sh("sh scripts/release-android.sh");
  expect(r.status, r.stderr).toBe(0);
  const trash = join(d, ".home/.Trash");
  expect(existsSync(trash) && readFileSync(join(trash, readdirSync(trash)[0], "mine.txt"), "utf8")).toBe("kept");
});

it("size:code names the folders that grew", () => {
  expect(grew("30\t10\tpackages/ai/a.ts\n5\t0\tpackages/net/b.ts\n99\t0\ttest/x.test.ts\n", "packages")).toBe(" Grew since master: packages/ai/ +20, packages/net/ +5.");
});

it("the live check reads a file the web build writes", () => {
  expect(readFileSync(join(HERE, "scripts/pwa.mjs"), "utf8")).toContain('join(dist, "version.json")');
  expect(readFileSync(join(HERE, "scripts/release.sh"), "utf8")).toContain("$LIVE/version.json");
});

it("mirror.sh removes what its own tools overlay left, and nothing else, before the static checks", () => {
  for (const f of ["scripts/mirror.sh", "scripts/mirror-flags.sh", "scripts/gate-steps.sh"]) copy(f);
  put(".gitignore", ".home/\n.bin/\npackages/tools/*\n"); put(".mirror-allow", "");
  execFileSync("git", ["init", "-q", "--bare", join(d, ".home/r.git")], { env }); git("remote", "add", "origin", join(d, ".home/r.git"));
  commit(`base\n\nMirror-Of: ${"0".repeat(40)}`); git("push", "-q", "origin", "master:main");
  // the tools branch: what the overlay lays over a checkout
  git("checkout", "-qb", "tools"); put("packages/tools/extra.ts", "tool\n"); put("test/tool.test.ts", "tool test\n"); put("scripts/build.mts", "tool build\n");
  git("add", "-f", "packages/tools/extra.ts", "test/tool.test.ts", "scripts/build.mts"); git("commit", "-qm", "tools"); git("push", "-q", "origin", "tools"); git("checkout", "-q", "master");
  put("next", "1"); commit("next");
  // left over from an earlier run (ignored and unignored), beside files that are the person's own
  put("packages/tools/extra.ts", "tool\n"); put("test/tool.test.ts", "tool test\n");
  put("packages/tools/mine.ts", "mine\n"); put("scripts/build.mts", "my own, same name\n");
  for (const n of ["gitleaks", "npx", "node", "actionlint"]) put(`.bin/${n}`, "#!/bin/sh\n", true);
  put(".bin/npm", `#!/bin/sh\ncase "$*" in *lint*) [ ! -e packages/tools/extra.ts ] && [ ! -e test/tool.test.ts ];; esac\n`, true);
  const r = sh("bash scripts/mirror.sh master --only lint");
  expect(r.status, r.stderr).toBe(0);
  for (const f of ["packages/tools/extra.ts", "test/tool.test.ts"]) expect(existsSync(join(d, f))).toBe(false);
  expect(readFileSync(join(d, "packages/tools/mine.ts"), "utf8")).toBe("mine\n");
  expect(readFileSync(join(d, "scripts/build.mts"), "utf8")).toBe("my own, same name\n");
});
