// Writes packages/tools/list.json (each built-in tool's name, group and inputs, without its code) and packages/tools/catalog.json (the family bundle each tool ships in).
// The app loads the list at start and a tool's code only when it runs (from its family's signed bundle, scripts/build-tools.mts).
// Run after adding or changing a tool: npx tsx scripts/tools-list.mts (test/tools.test.ts fails while they are out of date).
// The tools load through Vite (CyberChef op subpaths, extensionless imports), so the CLI runs the list test with TOOLS_LIST_WRITE set.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

if (import.meta.url === `file://${process.argv[1]}`) execFileSync("npx", ["vitest", "run", "test/tools.test.ts", "-t", "list.json|catalog.json"], { stdio: "inherit", env: { ...process.env, TOOLS_LIST_WRITE: "1" } });
else {
  const { ALL } = await import("../packages/tools/index");
  const { FAMILIES } = await import("../packages/tools/families");
  const toolList = () => ALL.map(({ id, name, summary, group, in: fields }) => ({ id, name, summary, group, in: fields }));
  /** Each tool's family: the bundle it ships in. */
  const famOf = async () => {
    const fam: Record<string, string> = {}, ids = new Set(ALL.map((t) => t.id));
    for (const [name, files] of Object.entries(FAMILIES)) for (const f of files) for (const t of (await import(`../packages/tools/${f}.ts`)).tools as { id: string }[]) if (ids.has(t.id)) fam[t.id] = name;
    return fam;
  };
  Object.assign(globalThis, { __toolList: toolList, __toolFam: famOf });
  if (process.env.TOOLS_LIST_WRITE) {
    writeFileSync(new URL("../packages/tools/list.json", import.meta.url), JSON.stringify(toolList()) + "\n");
    const at = new URL("../packages/tools/catalog.json", import.meta.url), key = (() => { try { return JSON.parse(readFileSync(at, "utf8")).key ?? ""; } catch { return ""; } })();
    writeFileSync(at, JSON.stringify({ key, fam: await famOf() }) + "\n"); // the publisher key is set by scripts/build-tools.mts
  }
}
export const toolList = () => (globalThis as unknown as { __toolList: () => unknown[] }).__toolList();
export const toolFam = () => (globalThis as unknown as { __toolFam: () => Promise<Record<string, string>> }).__toolFam();
