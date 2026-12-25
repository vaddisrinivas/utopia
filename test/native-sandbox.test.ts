// modules/utopia-sandbox on a desktop compiler: the same limits the web engine has (test/sandbox-escape.test.ts). Skipped where there is no compiler or vendored engine.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

const M = "modules/utopia-sandbox", Q = `${M}/vendor/quickjs-ng`;
const has = (c: string) => { try { execFileSync(c, ["--version"], { stdio: "ignore" }); return true; } catch { return false; } };

it.skipIf(!existsSync(`${Q}/quickjs.c`) || !has("clang++"))("bounds everything that reads the realm", () => {
  const dir = mkdtempSync(join(tmpdir(), "sbx-"));
  try {
    const flags = ['-DCONFIG_VERSION="ng"', "-D_GNU_SOURCE", "-w", "-O1", `-I${Q}`];
    const objects = ["quickjs", "cutils", "libregexp", "libunicode", "xsum"].map((f) => { const o = join(dir, `${f}.o`); execFileSync("clang", [...flags, "-c", `${Q}/${f}.c`, "-o", o]); return o; });
    execFileSync("clang++", [...flags, "-std=c++20", "-Itest/cpp", `-I${M}/cpp`, "test/cpp/sandbox_test.cpp", `${M}/cpp/UtopiaSandbox.cpp`, ...objects, "-o", join(dir, "t")]);
    const rows = execFileSync(join(dir, "t"), { encoding: "utf8", timeout: 90_000 }).trim().split("\n").map((l) => l.split("\t"));
    expect(rows.length).toBe(5);
    for (const [name, ms, out] of rows) {
      expect(Number(ms), name).toBeLessThan(3000);
      expect(out, name).toMatch(/"ok":false/);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}, 300_000);
