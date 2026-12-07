// Look · usability · usefulness review of every app. Needs the web dev server and OPENAI_API_KEY.
// tsx scripts/review.mts [url=http://localhost:8093] [ids…]   → $OUT/<id>.json, $OUT/shots/*.jpg, $OUT/README.md (OUT=review)
// Phase 1 drives each app on a phone-sized screen (open, add an entry via the form, screenshot each step).
// Phase 2 shows the screenshots + what happened to GPT as a critical app reviewer. Both phases cache per app; delete files to redo.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { chromium, type Page } from "playwright";

const [url = "http://localhost:8093", ...only] = process.argv.slice(2);
const ids = only.length ? only : readdirSync("apps").filter((f) => f.endsWith(".utopia.json")).map((f) => f.replace(".utopia.json", "")).sort();
const OUT = process.env.OUT ?? "review"; // fresh folder = fresh review
mkdirSync(`${OUT}/shots`, { recursive: true });
const pool = async <T,>(items: T[], n: number, fn: (t: T) => Promise<void>) => {
  const q = [...items];
  await Promise.all(Array.from({ length: n }, async () => { for (let t; (t = q.shift()) !== undefined; ) await fn(t).catch((e) => console.error(`✗ ${t}: ${(e as Error).message.split("\n")[0]}`)); }));
};

type Run = { steps: string[]; errors: string[]; shots: string[] };
async function drive(page: Page, id: string): Promise<Run> {
  const run: Run = { steps: [], errors: [], shots: [] };
  page.on("pageerror", (e) => run.errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && run.errors.push(m.text().slice(0, 200)));
  const shot = async (name: string) => {
    const path = `${OUT}/shots/${id}-${name}.jpg`;
    await page.waitForTimeout(400);
    await page.screenshot({ path, type: "jpeg", quality: 60, fullPage: true });
    run.shots.push(path);
  };
  const tap = async (name: RegExp) => {
    const b = page.getByRole("button", { name }).first();
    if (!(await b.isVisible().catch(() => false))) return false;
    await b.click();
    return true;
  };
  await page.goto(`${url}/app/${id}`, { waitUntil: "networkidle" });
  if (await tap(/^Allow & open$/)) run.steps.push("granted permissions");
  await page.waitForTimeout(600);
  await shot("home");
  if (await tap(/^(Add|New|Log|\+)/)) {
    run.steps.push("tapped the add button");
    await shot("form");
    const input = page.locator("input:not([type=range]), textarea").first();
    if (await input.isVisible().catch(() => false)) (await input.fill("Review test entry"), run.steps.push("typed 'Review test entry' in the first field"));
    if (await tap(/^(Save|Add|Done|Log)/)) run.steps.push("tapped save");
    await page.waitForTimeout(500);
    const seen = await page.getByText("Review test entry").first().isVisible().catch(() => false);
    run.steps.push(seen ? "the new entry is visible afterwards" : "the new entry is NOT visible afterwards");
    await shot("after");
  } else run.steps.push("no add/new button found on the first screen");
  return run;
}

const RUBRIC = `You review small personal apps for a phone app store. Be honest and critical, like a picky design lead.
Score 1-10: look (visual polish, hierarchy, spacing, legibility, nothing broken), usability (clear what to do, easy to add/find/change things, sensible inputs and labels, empty/error states), usefulness (would a real person keep this app; does it do the job its name promises better than a notes app).
Reply with JSON only: {"look":n,"usability":n,"usefulness":n,"verdict":"great|ok|weak|broken","issues":["short concrete problems"],"fixes":["short concrete changes that would raise the scores"]}`;

async function judge(id: string, run: Run) {
  const pkg = JSON.parse(readFileSync(`apps/${id}.utopia.json`, "utf8"));
  const content = [
    { type: "text", text: `App: ${pkg.name} — ${pkg.description}\nWhat happened when a tester used it:\n- ${run.steps.join("\n- ")}\nConsole errors: ${run.errors.length ? run.errors.slice(0, 5).join(" | ") : "none"}\nScreenshots (phone, in order): ${run.shots.map((s) => s.split("-").pop()).join(", ")}` },
    ...run.shots.map((s) => ({ type: "image_url", image_url: { url: `data:image/jpeg;base64,${readFileSync(s).toString("base64")}`, detail: "low" } })),
  ];
  for (let tries = 3; ; tries--) {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      body: JSON.stringify({ model: "gpt-5.5", reasoning_effort: "low", response_format: { type: "json_object" }, messages: [{ role: "system", content: RUBRIC }, { role: "user", content }] }),
    }).catch(() => null);
    if (res?.ok) return JSON.parse((await res.json()).choices[0].message.content);
    if (tries <= 1) throw new Error(`judge failed ${res?.status} ${res ? (await res.text()).slice(0, 200) : ""}`);
    await new Promise((r) => setTimeout(r, 3000));
  }
}

const browser = await chromium.launch();
let done = 0;
await pool(ids, 6, async (id) => {
  const file = `${OUT}/${id}.json`;
  const prev = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  if (!prev.run) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, colorScheme: "dark" });
    prev.run = await drive(await ctx.newPage(), id).finally(() => ctx.close());
    writeFileSync(file, JSON.stringify(prev, null, 1));
  }
  if (!prev.score) (prev.score = await judge(id, prev.run)), writeFileSync(file, JSON.stringify(prev, null, 1));
  if (++done % 25 === 0) console.log(`${done}/${ids.length}`);
});
await browser.close();

// Report: worst first, plus the most common issues across all apps.
const all = readdirSync(OUT).filter((f) => f.endsWith(".json")).map((f) => ({ id: f.slice(0, -5), ...JSON.parse(readFileSync(`${OUT}/${f}`, "utf8")) })).filter((r) => r.score);
const total = (r: { score: { look: number; usability: number; usefulness: number } }) => r.score.look + r.score.usability + r.score.usefulness;
all.sort((a, b) => total(a) - total(b));
const avg = (k: string) => (all.reduce((s, r) => s + r.score[k], 0) / all.length).toFixed(1);
const verdicts = all.reduce<Record<string, number>>((m, r) => ((m[r.score.verdict] = (m[r.score.verdict] ?? 0) + 1), m), {});
writeFileSync(
  `${OUT}/README.md`,
  [`# App review (${all.length} apps)`, `Average — look ${avg("look")}, usability ${avg("usability")}, usefulness ${avg("usefulness")}. Verdicts: ${JSON.stringify(verdicts)}`, "",
    "| app | look | use | useful | verdict | top issue |", "|---|---|---|---|---|---|",
    ...all.map((r) => `| [${r.id}](shots/${r.id}-home.jpg) | ${r.score.look} | ${r.score.usability} | ${r.score.usefulness} | ${r.score.verdict} | ${(r.score.issues?.[0] ?? "").replace(/\|/g, "/")} |`)].join("\n"),
);
console.log(`reviewed ${all.length}: look ${avg("look")} usability ${avg("usability")} usefulness ${avg("usefulness")} ${JSON.stringify(verdicts)}`);
