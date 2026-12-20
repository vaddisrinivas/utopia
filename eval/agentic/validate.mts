// `./validate <file>` inside the sandbox runs this. Plain-words verdict, exit 0 only when the app passes.
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { verdict, type Result } from "./verdict";

const [file] = process.argv.slice(2), variant = file?.endsWith(".spec.json") ? 2 : 1;
if (!file || !existsSync(file)) { console.log(`FAIL: ${file ?? "no file given"} does not exist. Usage: ./validate app.utopia.json`); process.exit(1); }
const out = join(mkdtempSync(join(tmpdir(), "age-")), "r.json"), repo = resolve(import.meta.dirname, "../..");
spawnSync("npx", ["vitest", "run", "test/agentic-validate.test.tsx", "--reporter=dot"], { cwd: repo, stdio: ["ignore", "ignore", "ignore"], env: { ...process.env, AGE_FILE: resolve(file), AGE_VARIANT: String(variant), AGE_OUT: out } });
if (!existsSync(out)) { console.log("FAIL: the checker itself did not run. Try again."); process.exit(1); }
const r = JSON.parse(readFileSync(out, "utf8")) as Result, v = verdict(r);
console.log(v.text);
process.exit(v.ok ? 0 : 1);
