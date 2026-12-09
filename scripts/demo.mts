// The demo video and poster: tsx scripts/demo.mts [url=http://localhost:8094] [--ai http://localhost:8799/v1] [--model sonnet]
// Records the web build (node scripts/serve.mjs dist 8094) at phone size, dark, with a real AI answering the chat (any
// OpenAI-style server: --ai; a key in DEMO_AI_KEY if it needs one). Writes docs/demo/utopia-demo.{mp4,gif} and the poster
// utopia-demo-poster.png (three phones). Needs ffmpeg. Nothing is staged: the chat's answers are whatever the AI did.
import { mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { chromium, type Page } from "playwright";

const args = process.argv.slice(2), opt = (k: string) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : undefined; };
const url = args.find((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--")) ?? "http://localhost:8094";
const ai = opt("ai") ?? "http://localhost:8799/v1", model = opt("model") ?? "sonnet", key = process.env.DEMO_AI_KEY ?? "";
const out = "docs/demo", tmp = "review/demo";
rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });

const size = { width: 390, height: 844 };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: 2, colorScheme: "dark", locale: "en-US", reducedMotion: "no-preference", serviceWorkers: "block", recordVideo: { dir: tmp, size: { width: 780, height: 1688 } } });
await ctx.addInitScript({ content: `if (!sessionStorage.getItem("demo")) { sessionStorage.setItem("demo", "1"); localStorage.setItem("utopia:intro", "1"); localStorage.setItem("utopia:theme", "dark"); localStorage.setItem("utopia:ai-url", ${JSON.stringify(ai)}); localStorage.setItem("utopia:model", ${JSON.stringify(model)}); ${key ? `localStorage.setItem("utopia:key", ${JSON.stringify(key)});` : ""} }` });
const p: Page = await ctx.newPage();
const shots: Record<string, Buffer> = {};
const pause = (ms: number) => p.waitForTimeout(ms);
const shot = async (name: string) => void (shots[name] = await p.screenshot());
/** Types like a person, then waits for the chat to finish answering (its Send button is back and nothing says Thinking). */
const ask = async (text: string) => {
  const box = p.getByLabel("Message");
  await box.click();
  await box.pressSequentially(text, { delay: 55 });
  await pause(400);
  await box.press("Enter");
  await p.getByText("Thinking…").waitFor({ timeout: 10_000 }).catch(() => {});
  await p.getByText("Thinking…").waitFor({ state: "detached", timeout: 120_000 });
  await pause(2500);
};

// 1. Home: apps, widgets, and the Ask bar
await p.goto(url, { waitUntil: "networkidle" });
await pause(2500);
await shot("home");
// 2. Ask: one thing to do, one thing to find out
await p.getByRole("button", { name: "Ask or tell Utopia" }).click();
await pause(1200);
await ask("Add oat milk to my shopping list");
await ask("What's on my shopping list now?");
await shot("chat");
// 3. The change is in the app
await p.goto(`${url}/app/food`, { waitUntil: "networkidle" });
await pause(1500);
await p.getByRole("button", { name: "Allow & open" }).click().catch(() => {}); // its consent screen, the first time it opens
await pause(1500);
await p.getByText("Shop", { exact: true }).first().click();
await pause(2500);
await shot("app");
// 4. 1,115 offline tools, found from Home's search
await p.goto(url, { waitUntil: "networkidle" });
await pause(800);
await p.getByRole("button", { name: "Search", exact: true }).click();
await p.getByPlaceholder(/^Search/).pressSequentially("pdf", { delay: 90 });
await pause(3500);
// 5. Three home screens
for (const style of ["index", "command", "springboard"]) {
  await p.evaluate((s) => localStorage.setItem("utopia:home", s), style);
  await p.goto(url, { waitUntil: "networkidle" });
  await pause(2200);
}
await ctx.close();
const webm = readdirSync(tmp).find((f) => f.endsWith(".webm"))!;
renameSync(`${tmp}/${webm}`, `${tmp}/demo.webm`);

// The poster: three phones on a dark slide, at 1920×1080
const img = (b: Buffer) => `data:image/png;base64,${b.toString("base64")}`;
const phone = (b: Buffer, label: string) => `<figure><div class="ph"><img src="${img(b)}"></div><figcaption>${label}</figcaption></figure>`;
const page = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
await page.setContent(`<style>
  body{margin:0;width:1920px;height:1080px;display:flex;align-items:center;gap:72px;padding:0 110px;box-sizing:border-box;
    background:radial-gradient(ellipse at 20% 30%,#2a2350,#0d0d14 60%);font-family:-apple-system,system-ui,sans-serif;color:#fff}
  .t{width:600px}.k{color:#8b7cf6;letter-spacing:.3em;font-weight:700;font-size:22px}.h{font-size:64px;font-weight:800;line-height:1.05;margin:18px 0}
  .s{color:#b9b9c8;font-size:26px;line-height:1.4}figure{margin:0;text-align:center}.ph{width:330px;height:714px;border-radius:44px;
    background:#000;padding:12px;box-shadow:0 30px 80px #0008,0 0 0 2px #333}.ph img{width:100%;height:100%;border-radius:34px;object-fit:cover;object-position:top}
  figcaption{margin-top:22px;font-size:26px;font-weight:600;color:#c9c3ff}</style>
  <div class="t"><div class="k">ASK, OR TELL</div><div class="h">Just ask.<br>It&rsquo;s done.</div><div class="s">Type what you want on Home. Utopia adds, changes and finds it across your apps, with Undo, using the AI you bring.</div></div>
  ${phone(shots.home, "Home")}${phone(shots.chat, "Ask Utopia")}${phone(shots.app, "Done, in the app")}`);
writeFileSync(`${out}/utopia-demo-poster.png`, await page.screenshot());
await browser.close();

const ff = (...a: string[]) => execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...a], { stdio: "inherit" });
ff("-i", `${tmp}/demo.webm`, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "26", "-movflags", "+faststart", "-vf", "scale=780:-2", `${out}/utopia-demo.mp4`);
ff("-i", `${tmp}/demo.webm`, "-vf", "fps=10,scale=360:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96[p];[b][p]paletteuse", `${out}/utopia-demo.gif`);
console.log(`${out}/utopia-demo.mp4, utopia-demo.gif, utopia-demo-poster.png`);
