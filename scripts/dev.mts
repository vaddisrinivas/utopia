// Watch an app file; on every save, validate it (check + lint) and run its examples/tests, then print.
//   npx tsx scripts/dev.mts <file.utopia.json or .utopia.yaml>
// Like test-app.mts but it stays open and re-runs on change; it never writes, builds or uploads.
import { existsSync, watch } from "node:fs";
import { formatVersion, loadApp, runCases, validate, type WithCases } from "./devkit.mts";
import { openLink, serveApp } from "./lib/serve-app";
import type { UtopiaPackage } from "@utopia/runtime/package";

const file = process.argv[2];
if (!file || file.startsWith("-") || !existsSync(file)) {
  const asked = file === "--help" || file === "-h";
  if (file && !asked) console.log(`no such file: ${file}`);
  console.log("usage: npm run dev -- <file.utopia.json or .utopia.yaml>   re-checks it on every save and serves it to a web build (DEV_PORT sets the port)");
  process.exit(asked ? 0 : 1);
}

async function once() {
  const stamp = new Date().toLocaleTimeString();
  let input: unknown;
  try {
    input = loadApp(file);
  } catch (e) {
    console.log(`[${stamp}] ${file}: ${(e as Error).message}`);
    return;
  }
  const { errors, warnings } = validate(input);
  const v = formatVersion(input);
  console.log(`[${stamp}] ${file} [${v.format} level ${v.level}, needs ${v.needs}, dataVersion ${v.dataVersion}]`);
  errors.forEach((e) => console.log(`  error: ${e}`));
  warnings.forEach((w) => console.log(`  warning: ${w}`));
  if (errors.length) return console.log("  blocked: fix the errors above before it will install");
  const { results } = await runCases(input as UtopiaPackage & WithCases);
  if (!results.length) return console.log("  ok");
  for (const r of results) {
    console.log(`  ${r.ok ? "pass" : "FAIL"} ${r.kind}: ${r.name}`);
    r.problems.forEach((p) => console.log(`    ${p}`));
  }
}

let running = Promise.resolve(), queued = false;
const schedule = () => {
  if (queued) return;
  queued = true;
  running = running.then(async () => { queued = false; await once().catch((e) => console.log(`  ${(e as Error).message}`)); });
};

const { url } = await serveApp(() => loadApp(file), Number(process.env.DEV_PORT ?? 0));
console.log(`open in a web build: ${openLink(url)}`);
console.log(`watching ${file} — save it to re-check (Ctrl-C to stop)`);
schedule();
let timer: NodeJS.Timeout | undefined;
watch(file, () => { clearTimeout(timer); timer = setTimeout(schedule, 50); }); // coalesce the burst of events one save emits
