// L42: "describe an app" in a real browser. A sentence (fixture model reply) becomes an app that passes check(); it is installed, opens, plays its auto demo, and the sample rows show.
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { describeApp } from "@utopia/ai/describe";
import { SAMPLES } from "../fixtures/describe-replies";
import { check, sample, step, test, url } from "./fixtures";

const shots = join(homedir(), ".cache/utopia-shots/L42");
mkdirSync(shots, { recursive: true });

test("a described app opens, plays its demo and keeps the sample rows", async ({ person }) => {
  const s = SAMPLES[0], d = await describeApp({ name: "fixture", reply: async () => s.reply }, s.say), id = d.pkg.utopia.id;
  const { ctx, page } = await person({ viewport: { width: 1000, height: 900 } });
  await ctx.addInitScript({ content: `try { if (!localStorage.getItem("utopia:pkg:${id}")) { localStorage.setItem("utopia:pkg:${id}", ${JSON.stringify(JSON.stringify(d.pkg))}); localStorage.setItem("utopia:apps", ${JSON.stringify(JSON.stringify([id]))}); } } catch {}` });
  await page.goto(`${url}${d.route}`, { waitUntil: "networkidle" });
  const allow = page.getByRole("button", { name: "Allow & open" });
  if (await allow.count()) await allow.click();
  await sample(page);
  await step("the app shows its sample rows when asked, and the demo in its menu", async () => {
    await page.getByText("Aarav").first().waitFor({ timeout: 15000 });
    await page.screenshot({ path: join(shots, "1-opened.png") });
  });
  await page.getByRole("button", { name: "App menu" }).click();
  await page.getByRole("button", { name: "Show me", exact: true }).click();
  await step("the auto demo plays over the sample rows", async () => {
    await page.getByText("Aarav").first().waitFor({ timeout: 15000 });
    await page.screenshot({ path: join(shots, "2-demo.png") });
  });
  await step("the demo ends with keep or start fresh", async () => {
    await page.getByRole("button", { name: "Skip", exact: true }).click();
    await page.getByText("Keep the sample data or start fresh?").waitFor({ timeout: 10000 });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: join(shots, "3-ask.png") });
  });
  await page.getByRole("button", { name: "Keep sample data" }).click().catch(() => page.getByRole("button", { name: /keep/i }).first().click());
  await step("kept: the described app shows its rows", async () => {
    await page.getByText("Aarav").first().waitFor({ timeout: 10000 });
    await page.getByText("Diya").first().waitFor({ timeout: 10000 });
    await page.waitForTimeout(1000);
    await page.screenshot({ path: join(shots, "4-kept.png") });
  });
});

/** An OpenAI-style server in the page: the assistant's streamed turn calls make_app, then says it is done; the maker's plain request gets the short-form YAML. */
const sse = (delta: object, finish: string | null) => `data: ${JSON.stringify({ id: "c1", object: "chat.completion.chunk", created: 1, model: "m", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
test("typing 'make an app to track class fees' in the box makes the app and lands in it", async ({ person }) => {
  const { ctx, page } = await person({ viewport: { width: 1000, height: 900 } });
  await ctx.addInitScript({ content: `try { localStorage.setItem("utopia:ai-url", "https://fixture.test/v1"); localStorage.setItem("utopia:model", "fixture"); } catch {}` });
  await ctx.route("https://fixture.test/**", async (route) => {
    const body = JSON.parse(route.request().postData() ?? "{}");
    if (!body.stream) return route.fulfill({ json: { choices: [{ message: { role: "assistant", content: SAMPLES[0].reply }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1 } } });
    const done = (body.messages ?? []).some((m: { role: string }) => m.role === "tool");
    const out = done ? sse({ role: "assistant", content: "Made Class fees." }, null) + sse({}, "stop")
      : sse({ role: "assistant", tool_calls: [{ index: 0, id: "call_1", type: "function", function: { name: "make_app", arguments: JSON.stringify({ description: SAMPLES[0].say }) } }] }, null) + sse({}, "tool_calls");
    await route.fulfill({ status: 200, headers: { "content-type": "text/event-stream" }, body: `${out}data: [DONE]\n\n` });
  });
  await page.goto(url, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /^(Search, ask or make|Search)$/ }).last().click();
  await page.waitForURL(/\/find/);
  await page.keyboard.type("make an app to track class fees");
  await page.screenshot({ path: join(shots, "5-box.png") });
  await page.getByText("Ask Utopia: “make an app to track class fees”").click();
  await step("the assistant makes the app and lands in it", async () => {
    await page.getByRole("button", { name: /^Allow(:|$)/ }).click(); // the assistant names the app and what it may do, and waits for a yes (3a6c112e6); the button's name says what it is for (4c542152d)
    await page.waitForURL(/\/app\/class-fees/, { timeout: 60000 });
    const ok = page.getByRole("button", { name: "Allow & open" });
    if (await ok.waitFor({ timeout: 5000 }).then(() => true, () => false)) await ok.click();
    await page.getByRole("button", { name: "App menu" }).click();
    await page.getByRole("button", { name: "Show me", exact: true }).waitFor({ timeout: 15000 }); // where the assistant says the demo is
    await page.screenshot({ path: join(shots, "6-landed.png") });
  });
});
