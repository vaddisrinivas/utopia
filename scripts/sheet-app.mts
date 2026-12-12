// Spreadsheet → proposed app: `npx tsx scripts/sheet-app.mts books.csv "My books"` writes my-books.utopia.json and prints the proposal's fields.
// Edit the printed spec (or the file) and forge again; the proposal is a starting point, not a final app.
import { readFileSync, writeFileSync } from "node:fs";
import { check, lint, type UtopiaPackage } from "../src/utopia/package";
import { proposeApp } from "../packages/import/propose";

const [file, name = "My list"] = process.argv.slice(2);
if (!file) { console.log('usage: sheet-app <file.csv> ["App name"]'); process.exit(1); }
const { spec, notes, app } = proposeApp(readFileSync(file, "utf8"), name), out = `${spec.id}.utopia.json`;
writeFileSync(out, JSON.stringify(app, null, 1) + "\n");
console.log(`${out}: ${spec.fields.map((f) => `${f.label}:${f.type}`).join(", ")}`);
notes.forEach((n) => console.log(`  note: ${n}`));
[...check(app), ...lint(app as unknown as UtopiaPackage)].forEach((m) => console.log(`  check: ${m}`));
