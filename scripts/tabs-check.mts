// Two tabs in a real browser: tsx scripts/tabs-check.mts [url=http://localhost:8094]
// One site open twice (one context: one localStorage, one IndexedDB). A habit added in each shows in both, and survives a reload.
import { mkdirSync } from "node:fs";
import { chromium, type Page } from "playwright";

const url = process.argv[2] ?? "http://localhost:8094";
const out = "review/tabs";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: "dark" });
const errors: string[] = [];
const ok: string[] = [], bad: string[] = [];
const expect = (name: string, pass: boolean) => (pass ? ok : bad).push(name);
const open = async () => {
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(`${url}/app/habits`, { waitUntil: "networkidle" });
  const allow = p.getByRole("button", { name: "Allow & open" }); // the first open asks for consent
  if (await allow.count()) await allow.click();
  await p.getByRole("button", { name: "New habit" }).waitFor();
  return p;
};
const add = async (p: Page, name: string) => {
  await p.getByRole("button", { name: "New habit" }).click();
  await p.getByLabel("Habit").fill(name);
  await p.getByRole("button", { name: "Add habit" }).click();
  await p.waitForTimeout(800); // saved, the lock released, the other tab told and reloaded
};
const has = async (p: Page, ...names: string[]) => {
  const t = (await p.textContent("body")) ?? "";
  return names.every((n) => t.includes(n));
};
const saved = (p: Page) => p.evaluate(() => (JSON.parse(localStorage.getItem("utopia:data:habits") ?? "{}").habits ?? []).map((h: { name: string }) => h.name)) as Promise<string[]>;

const a = await open(), b = await open();
await add(a, "Walk the dog");
expect("added in A: shows in B without a reload", await has(b, "Walk the dog"));
await add(b, "Stretch");
expect("added in B after: A has both", await has(a, "Walk the dog", "Stretch"));
expect("B has both", await has(b, "Walk the dog", "Stretch"));
expect("both tabs hold the same saved data", JSON.stringify(await saved(a)) === JSON.stringify(await saved(b)) && (await saved(a)).includes("Stretch"));
await Promise.all([a.screenshot({ path: `${out}/1-tab-a.png` }), b.screenshot({ path: `${out}/2-tab-b.png` })]);
await Promise.all([a.reload({ waitUntil: "networkidle" }), b.reload({ waitUntil: "networkidle" })]);
await a.waitForTimeout(800);
expect("after a reload both tabs still have both", (await has(a, "Walk the dog", "Stretch")) && (await has(b, "Walk the dog", "Stretch")));
expect("no page errors", !errors.length);

await browser.close();
ok.forEach((n) => console.log(`  ✓ ${n}`));
bad.forEach((n) => console.log(`  ✗ ${n}`));
errors.forEach((e) => console.log(`  page error: ${e}`));
console.log(`${ok.length}/${ok.length + bad.length} passed`);
process.exit(bad.length ? 1 : 0);
