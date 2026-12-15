// Two tabs in a real browser: one site open twice (one context: one localStorage, one IndexedDB). A habit added in each shows in both, and survives a reload.
import type { Page } from "@playwright/test";
import { check, test, url } from "./fixtures";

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

test("two tabs share one store", async ({ person }) => {
  const { ctx, page: a } = await person({ viewport: { width: 390, height: 844 }, serviceWorkers: "allow" });
  const open = async (p: Page) => {
    await p.goto(`${url}/app/habits`, { waitUntil: "networkidle" });
    const allow = p.getByRole("button", { name: "Allow & open" }); // the first open asks for consent
    if (await allow.count()) await allow.click();
    await p.getByRole("button", { name: "New habit" }).waitFor();
    return p;
  };
  await open(a);
  const b = await open(await ctx.newPage());
  await add(a, "Walk the dog");
  check("added in A: shows in B without a reload", await has(b, "Walk the dog"));
  await add(b, "Stretch");
  check("added in B after: A has both", await has(a, "Walk the dog", "Stretch"));
  check("B has both", await has(b, "Walk the dog", "Stretch"));
  check("both tabs hold the same saved data", JSON.stringify(await saved(a)) === JSON.stringify(await saved(b)) && (await saved(a)).includes("Stretch"));
  await Promise.all([a.reload({ waitUntil: "networkidle" }), b.reload({ waitUntil: "networkidle" })]);
  await a.waitForTimeout(800);
  check("after a reload both tabs still have both", (await has(a, "Walk the dog", "Stretch")) && (await has(b, "Walk the dog", "Stretch")));
});
