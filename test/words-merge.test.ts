// Parallel lanes add different words to the same file: git must merge them with no conflict (.gitattributes merge=union, one line per entry).
import { execSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const dir = "src/shell/strings/", files = ["words/en.json", "words/de.json", "table/de.json"];
const add = (text: string, line: string, array: boolean) => text.replace(array ? /\n""\n\]/ : /\n"": ""\n\}/, `\n${line}${array ? '\n""\n]' : '\n"": ""\n}'}`);

describe("words files", () => {
  it("merge cleanly when two branches add different words, and stay valid JSON", () => {
    const d = mkdtempSync(join(tmpdir(), "words-"));
    const sh = (c: string) => execSync(c, { cwd: d, stdio: "pipe", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" } });
    sh("git init -q -b main");
    copyFileSync(".gitattributes", join(d, ".gitattributes"));
    for (const s of ["words", "table"]) mkdirSync(join(d, dir, s), { recursive: true });
    for (const f of files) copyFileSync(dir + f, join(d, dir + f));
    sh("git add -A && git commit -qm base");
    for (const b of ["a", "b"]) {
      sh(`git checkout -q -b ${b} main`);
      for (const f of files) { const p = join(d, dir + f), arr = f === "words/en.json"; writeFileSync(p, add(readFileSync(p, "utf8"), arr ? `"New word ${b}",` : `"New word ${b}": "Neues ${b}",`, arr)); }
      sh(`git commit -qam ${b}`);
    }
    sh("git checkout -q a && git merge -q --no-edit b");
    for (const f of files) {
      const j = JSON.parse(readFileSync(join(d, dir + f), "utf8"));
      const has = (k: string) => (Array.isArray(j) ? j.includes(k) : k in j);
      expect([has("New word a"), has("New word b")]).toEqual([true, true]);
    }
  });
});
