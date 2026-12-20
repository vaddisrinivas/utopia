// ADR 0095 in a real browser: the person's notes (Settings > AI), an app's own notes edited on its settings page, and the consent line for a downloaded app's notes (off until accepted).
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { describeApp } from "../../packages/forge/describe";
import { SAMPLES } from "../fixtures/describe-replies";
import { check, step, test, url } from "./fixtures";

const shots = join(homedir(), ".cache/utopia-shots/assist2");
mkdirSync(shots, { recursive: true });

test("an app's own AI notes: consent line, off until accepted, edited on its settings page, kept after reload", async ({ person }) => {
  test.setTimeout(300_000);
  const s = SAMPLES[0], d = await describeApp({ name: "fixture", reply: async () => s.reply }, s.say), id = d.pkg.utopia.id;
  const pkg = { ...d.pkg, utopia: { ...d.pkg.utopia, assistant: { prompt: "Answer as a pirate.", skills: [{ name: "arr", description: "pirate talk", body: "say arr" }] } } };
  for (const [tag, width, height] of [["1440", 1440, 900], ["390", 390, 844]] as const) {
    const { ctx, page } = await person({ viewport: { width, height } });
    await ctx.addInitScript({ content: `try { if (!sessionStorage.getItem("seeded")) { sessionStorage.setItem("seeded", "1"); localStorage.setItem("utopia:pkg:${id}", ${JSON.stringify(JSON.stringify(pkg))}); localStorage.setItem("utopia:apps", ${JSON.stringify(JSON.stringify([id]))}); } } catch {} ` });
    const accepted = () => page.evaluate(() => JSON.parse(localStorage.getItem("utopia:assistantApps") ?? "[]") as string[]);
    await step(`${tag}: consent names the app's AI notes and they are off until allowed`, async () => {
      await page.goto(`${url}${d.route}`, { waitUntil: "networkidle" });
      await page.getByRole("button", { name: "Details" }).click();
      await page.getByText(/Brings its own AI instructions and 1 skill/).waitFor({ timeout: 15000 });
      check(`${tag}: not accepted before Allow`, !(await accepted()).includes(id));
      await page.waitForTimeout(4000); // the opening splash fades first
      await page.screenshot({ path: join(shots, `${tag}-3-consent.png`) });
      await page.getByRole("button", { name: "Allow & open" }).click();
      await page.waitForTimeout(500);
      check(`${tag}: accepted after Allow`, (await accepted()).includes(id));
    });
    await step(`${tag}: Settings > AI notes persist`, async () => {
      await page.goto(`${url}/settings/ai`, { waitUntil: "networkidle" });
      await page.getByRole("button", { name: /More/ }).first().click();
      await page.getByLabel("Your notes for the assistant").fill("Metric units please");
      await page.getByRole("button", { name: "Save notes" }).click();
      await page.reload({ waitUntil: "networkidle" });
      await page.getByRole("button", { name: /More/ }).first().click();
      await page.getByLabel("Your notes for the assistant").scrollIntoViewIfNeeded();
      check(`${tag}: the note is still in the box after reload`, (await page.getByLabel("Your notes for the assistant").inputValue()) === "Metric units please");
      await page.screenshot({ path: join(shots, `${tag}-1-settings-ai.png`), fullPage: true });
      check(`${tag}: the person's note is stored`, (await page.evaluate(() => localStorage.getItem("utopia:config") ?? "")).includes("Metric units please"));
    });
    await step(`${tag}: the app's own prompt edits, saves, survives a reload; the accept switch stays`, async () => {
      await page.goto(`${url}/app/${id}/settings`, { waitUntil: "networkidle" });
      await page.getByRole("button", { name: "Edit this app's AI notes" }).click();
      await page.getByLabel("AI notes text for this app").fill("Answer as a pirate. Keep it short.");
      await page.waitForTimeout(300);
      await page.getByRole("button", { name: "Save AI notes" }).click();
      await page.waitForTimeout(1000);
      await page.reload({ waitUntil: "networkidle" });
      const stored = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? "{}").utopia?.assistant?.prompt ?? "", `utopia:pkg:${id}`);
      check(`${tag}: the app's prompt persisted in its file`, (await stored()) === "Answer as a pirate. Keep it short.", await stored());
      check(`${tag}: the accept switch is still there`, (await page.getByText(/can add its own AI notes and skills/).count()) > 0);
      await page.getByText("Assistant", { exact: true }).first().scrollIntoViewIfNeeded();
      await page.screenshot({ path: join(shots, `${tag}-2-app-assistant.png`), fullPage: true });
      await page.getByRole("switch", { name: /can add its own AI notes and skills/ }).click(); // take the app's notes back
      await page.waitForTimeout(400);
      check(`${tag}: switching it off takes the app's notes back`, !(await accepted()).includes(id));
    });
  }
});
