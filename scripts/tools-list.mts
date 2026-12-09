// Writes packages/tools/list.json: each built-in tool's name, group and inputs, without its code. The app loads this list at start and a tool's code only when it runs.
// Run after adding or changing a tool: npx tsx scripts/tools-list.mts (test/tools.test.ts fails while the list is out of date).
// The tools load through Vite (CyberChef op subpaths, extensionless imports), so the CLI runs the list test with TOOLS_LIST_WRITE set.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

if (import.meta.url === `file://${process.argv[1]}`) execFileSync("npx", ["vitest", "run", "test/tools.test.ts", "-t", "list.json"], { stdio: "inherit", env: { ...process.env, TOOLS_LIST_WRITE: "1" } });
else {
  const { ALL } = await import("../packages/tools/index");
  const toolList = () => ALL.map(({ id, name, summary, group, in: fields }) => ({ id, name, summary, group, in: fields }));
  if (process.env.TOOLS_LIST_WRITE) writeFileSync(new URL("../packages/tools/list.json", import.meta.url), JSON.stringify(toolList()) + "\n");
  Object.assign(globalThis, { __toolList: toolList });
}
export const toolList = () => (globalThis as unknown as { __toolList: () => unknown[] }).__toolList();
