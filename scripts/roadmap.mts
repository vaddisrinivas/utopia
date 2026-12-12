// Writes the roadmap in README.md from docs/roadmap.json, between the roadmap markers.
//   npx tsx scripts/roadmap.mts          write README.md
//   npx tsx scripts/roadmap.mts --check  exit 1 if README.md is out of date (test/roadmap.test.ts runs the same check)
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
export const START = "<!-- roadmap:start -->";
export const END = "<!-- roadmap:end -->";

type Item = { title: string; status: "planned" | "in progress" | "done"; note?: string };

/** The README's roadmap section, as a list with status. */
export function section(items: Item[]): string {
  return items.map((i) => `- ${i.title}: *${i.status}*${i.note ? `. ${i.note}` : ""}`).join("\n");
}

/** The README text with its roadmap section replaced. Throws if the markers are missing. */
export function render(readme: string, items: Item[]): string {
  const a = readme.indexOf(START), b = readme.indexOf(END);
  if (a < 0 || b < a) throw new Error(`README.md: missing ${START} / ${END} markers`);
  return `${readme.slice(0, a + START.length)}\n${section(items)}\n${readme.slice(b)}`;
}

const load = () => JSON.parse(readFileSync(join(root, "docs/roadmap.json"), "utf8")).items as Item[];

/** Whether README.md on disk is out of date. */
export function stale(): boolean {
  const readme = readFileSync(join(root, "README.md"), "utf8");
  return render(readme, load()) !== readme;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.argv.includes("--check")) {
    if (stale()) { console.error("README roadmap out of date\nrun: npx tsx scripts/roadmap.mts"); process.exit(1); }
    console.log("roadmap: up to date");
  } else {
    const readme = readFileSync(join(root, "README.md"), "utf8");
    writeFileSync(join(root, "README.md"), render(readme, load()));
    console.log("roadmap: wrote README.md");
  }
}
