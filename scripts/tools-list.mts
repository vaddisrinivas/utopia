// Writes packages/tools/list.json: each built-in tool's name, group and inputs, without its code. The app loads this list at start and a tool's code only when it runs.
// Run after adding or changing a tool: npx tsx scripts/tools-list.mts (test/tools.test.ts fails while the list is out of date).
import { writeFileSync } from "node:fs";
import { ALL } from "../packages/tools/index";

export const toolList = () => ALL.map(({ id, name, summary, group, in: fields }) => ({ id, name, summary, group, in: fields }));
if (import.meta.url === `file://${process.argv[1]}`) {
  writeFileSync(new URL("../packages/tools/list.json", import.meta.url), JSON.stringify(toolList()) + "\n");
  console.log(`wrote ${ALL.length} tools to packages/tools/list.json`);
}
