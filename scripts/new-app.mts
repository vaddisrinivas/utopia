// Start a new app: the first-app guide's counter under your id, checked, then re-checked on every save (scripts/dev.mts).
//   npm run new -- <id> [--no-watch]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [id, ...flags] = process.argv.slice(2), asked = id === "--help" || id === "-h";
if (!id || !/^[a-z0-9][a-z0-9-]*$/.test(id)) {
  console.log("usage: npm run new -- <id> [--no-watch]   writes <id>.utopia.json (small letters, digits, dashes) and watches it");
  process.exit(asked ? 0 : 1);
}
const file = join(process.env.NEW_APP_DIR ?? ".", `${id}.utopia.json`);
if (existsSync(file)) {
  console.log(`${file} is already there`);
  process.exit(1);
}
const app = JSON.parse(/```json\n([\s\S]*?)\n```/.exec(readFileSync(new URL("../docs/guide/first-app.md", import.meta.url), "utf8"))![1]);
const name = id.replace(/(^|-)(\w)/g, (_, gap: string, c: string) => `${gap ? " " : ""}${c.toUpperCase()}`);
app.name = name;
app.messages[0].createSurface.components.find((c: { id: string }) => c.id === "title").text = `# ${name}`;
app.utopia.id = id;
writeFileSync(file, `${JSON.stringify(app, null, 2)}\n`);
console.log(`wrote ${file}`);
if (!flags.includes("--no-watch")) {
  process.argv = [process.argv[0], process.argv[1], file];
  await import("./dev.mts");
}
