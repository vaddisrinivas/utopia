// SC8: Hollowtone in a real browser (npx playwright test --project=echo --workers=1), at 375 and 1440: the title, a pulse, the Ear lab, Trophies, and cave 1 played to the exit with the keyboard.
// Shots go to ~/.cache/utopia-shots/SC8/. No uncaught page error, no console error.
import { homedir } from "node:os";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { BENIGN_CONSOLE as BENIGN, check, test, url } from "./fixtures";
import { COLS, MAPS, TILE } from "../echoApp";

const OUT = join(homedir(), ".cache/utopia-shots/SC8"), SPEED = 96;
const grid = (MAPS[0].map as string[]), find = (ch: string) => grid.flatMap((l, r) => [...l].flatMap((x, c) => (x === ch ? [[c, r] as [number, number]] : [])));
/** Tile route from `a` to `b`, as straight runs: [key, tiles]. */
function runs(a: [number, number], b: [number, number]) {
  const k = (c: number, r: number) => r * COLS + c, prev = new Map<number, number>([[k(...a), -1]]), q = [a];
  while (q.length) { const [c, r] = q.shift()!; for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = [c + dc, r + dr] as [number, number]; if (grid[n[1]]?.[n[0]] && grid[n[1]][n[0]] !== "#" && !prev.has(k(...n))) { prev.set(k(...n), k(c, r)); q.push(n); } } }
  const path: [number, number][] = [];
  for (let x = k(...b); x !== -1; x = prev.get(x)!) path.unshift([x % COLS, Math.floor(x / COLS)]);
  const out: [string, number][] = [];
  for (let i = 1; i < path.length; i++) {
    const key = path[i][0] > path[i - 1][0] ? "ArrowRight" : path[i][0] < path[i - 1][0] ? "ArrowLeft" : path[i][1] > path[i - 1][1] ? "ArrowDown" : "ArrowUp";
    if (out.length && out[out.length - 1][0] === key) out[out.length - 1][1]++; else out.push([key, 1]);
  }
  return out;
}

test.describe.configure({ timeout: 240_000 });
for (const viewport of [{ width: 375, height: 812 }, { width: 1440, height: 900 }])
  test.describe(`at ${viewport.width}`, () => {
    test.use({ viewport, serviceWorkers: "block", colorScheme: "dark" });
    test("Hollowtone: title, pulse, ear lab, trophies, cave 1 to the exit", async ({ page: p, context: ctx }) => {
      const errors: string[] = [], w = viewport.width;
      await ctx.addInitScript({ content: `try { localStorage.setItem("utopia:intro", "1"); localStorage.setItem("utopia:keepNoteSeen", "1"); } catch {}` });
      await ctx.route((u) => !["localhost", "127.0.0.1"].includes(u.hostname), (r) => (r.request().resourceType() === "document" ? r.fulfill({ status: 200, contentType: "text/html", body: "" }) : r.abort()));
      p.on("pageerror", (e) => errors.push(`uncaught: ${e.message.slice(0, 160)}`));
      p.on("console", (m) => m.type() === "error" && !BENIGN.test(m.text()) && errors.push(`console: ${m.text().slice(0, 160)}`));
      // held out of the catalog (apps/hold.json: it waits on spatial sound), so it can't be fetched by name: its file is pasted in, as a person who has it would
      await p.goto(`${url}/discover`, { waitUntil: "load", timeout: 45000 });
      await p.getByRole("button", { name: "Paste link" }).first().click();
      await p.getByLabel("Link to an app").fill(readFileSync("apps/echo-game.utopia.json", "utf8"));
      await p.getByRole("button", { name: "Install", exact: true }).click();
      await p.getByRole("button", { name: "Allow & open" }).click();
      await p.getByRole("button", { name: "How it works" }).waitFor({ timeout: 30000 });
      await p.clock.install(); // the page's clock is this test's from here: a key is held for so much game time, however busy the machine is
      await p.goto(`${url}/app/echo-game`, { waitUntil: "load", timeout: 45000 }); // installed now, and Discover's box with the whole file in it is gone from the page
      await p.getByText("How it works").first().waitFor({ timeout: 30000 });
      await p.waitForTimeout(500);
      await p.screenshot({ path: join(OUT, `title-${w}.png`) });
      // a pulse: the ring and the lit stone, a moment later
      await p.keyboard.press("Space");
      await p.waitForTimeout(450);
      await p.screenshot({ path: join(OUT, `pulse-${w}.png`) });
      // cave 1 to the exit: first the shard (sealed exit otherwise), then the exit
      const start = find("P")[0], shard = find("o")[0], exit = find("X")[0];
      const walk = async (rs: [string, number][]) => { for (const [key, n] of rs) { await p.keyboard.down(key); await p.clock.runFor(Math.round((n * TILE / SPEED) * 1000)); await p.keyboard.up(key); await p.clock.runFor(60); } };
      await p.clock.pauseAt(await p.evaluate(() => Date.now() + 100));
      await walk(runs(start, shard));
      await p.keyboard.press("Space");
      await p.clock.runFor(300);
      await p.screenshot({ path: join(OUT, `shard-${w}.png`) });
      await walk(runs(shard, exit));
      await p.clock.runFor(800);
      await p.clock.resume();
      await p.waitForTimeout(800);
      const level = await p.evaluate(() => document.body.innerText.match(/Cave\s*\n?\s*(\d)/)?.[1] ?? "");
      await p.screenshot({ path: join(OUT, `win-${w}.png`) });
      check("cave 1 cleared: the app moved on to cave 2", level === "2", `Cave stat reads "${level}"`);
      await p.getByRole("button", { name: "Ear lab" }).first().click();
      await p.getByText("Train for audio-first play").waitFor({ timeout: 15000 });
      await p.waitForTimeout(500);
      await p.screenshot({ path: join(OUT, `ear-lab-${w}.png`) });
      await p.getByRole("button", { name: "Back" }).first().click();
      await p.getByRole("button", { name: "Trophies" }).first().click();
      await p.getByText("First light").waitFor({ timeout: 15000 });
      await p.waitForTimeout(800);
      await p.screenshot({ path: join(OUT, `trophies-${w}.png`) });
      check(`no page errors at ${w}`, !errors.length, errors.join(" | "));
    });
  });
