// The engine bundles the game tests keep between runs (test/helpers/engine.ts): an edited file is never served from an older build.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { bundle } from "./helpers/engine";

let dir: string, key: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "bundle-test-")); key = basename(dir); });
afterEach(() => { rmSync(dir, { recursive: true }); rmSync(join(tmpdir(), `utopia-engine-${key}.json`), { force: true }); });

it("a file edited while the build ran is built again", async () => {
  const main = join(dir, "main.js");
  writeFileSync(main, 'console.log("one")');
  const edit = { name: "edit", setup: (b: { onEnd(f: () => void): void }) => b.onEnd(() => writeFileSync(main, 'console.log("two")')) };
  await bundle(key, { entryPoints: [main], plugins: [edit] });
  expect(await bundle(key, { entryPoints: [main] })).toContain("two");
});
it("a change to how it is built builds it again", async () => {
  const main = join(dir, "main.js"), how = join(dir, "how.json");
  writeFileSync(main, "console.log(MODE)");
  writeFileSync(how, "1");
  await bundle(key, { entryPoints: [main], define: { MODE: '"one"' } }, [how]);
  expect(await bundle(key, { entryPoints: [main], define: { MODE: '"two"' } }, [how])).toContain("one"); // kept: nothing says it changed
  writeFileSync(how, "2");
  expect(await bundle(key, { entryPoints: [main], define: { MODE: '"two"' } }, [how])).toContain("two");
});
