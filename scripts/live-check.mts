// Play together live, in real browsers (docs/decisions/0032-play-together-live.md): tsx scripts/live-check.mts [web=<url>] [relay=<url>] [--shots]
// One host page (the web app, a game in its sealed frame) and four controller pages, each its own browser context, joined by real WebRTC through the local relay's /signal mailbox.
// 1. A probe game with a d-pad layout: every player is let in, then each presses a button 25 times; the game measures the time from the controller's clock stamp to the event reaching it.
//    The check fails when the median is over 25 ms or the 95th percentile over 50 ms (on this machine, in both light and dark).
// 2. The Board engine with Phones as hands: four phones in, Start, the seat to move taps a tile on its map twice, the board moves on and the next phone's map goes live.
// Screenshots (host and controller, 375 and 1440 wide, light and dark) go to review/live-play/. With no urls given it serves dist/ (npm run build:web first) and the relay itself, and stops both.
import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Frame, type Page, chromium } from "playwright";
import { gameId, hex } from "../src/games/entry";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1);
const out = "review/live-play";
mkdirSync(out, { recursive: true });
const free = () => new Promise<number>((ok) => { const s = createServer().listen(0, "127.0.0.1", () => { const p = (s.address() as { port: number }).port; s.close(() => ok(p)); }); });
const up = async (url: string) => { for (let i = 0; i < 100; i++) { if (await fetch(url).then((r) => r.status < 500, () => false)) return; await new Promise((r) => setTimeout(r, 200)); } throw new Error(`${url} did not start`); };
const kids: ChildProcess[] = [];
process.on("exit", () => kids.forEach((k) => k.kill())); // no server is left running, whatever happens
let web = arg("web"), relay = arg("relay");
if (!web) { const p = await free(); kids.push(spawn("node", ["scripts/serve.mjs", "dist", String(p)], { stdio: "ignore" })); web = `http://127.0.0.1:${p}`; await up(web); }
if (!relay) { const p = await free(); kids.push(spawn("node_modules/.bin/tsx", ["scripts/relay.mts", String(p), mkdtempSync(join(tmpdir(), "live-relay-"))], { stdio: "ignore", env: { ...process.env, RELAY_RATE: "6000" } })); relay = `http://127.0.0.1:${p}`; await up(`${relay}/health`); }

// ---- the games, as a catalog would serve them (answered inside the page: nothing is hosted)
const shim = readFileSync("src/games/utopia-game.js");
const thumb = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8" fill="#7c9cff"/></svg>');
const probeHtml = Buffer.from(`<!doctype html><meta charset="utf-8"><title>Probe</title><body style="font:20px system-ui;color:#fff;background:#123"><p id="t">Live probe</p>
<script src="utopia-game.js"></script><script>
window.lat = [];
utopia.live.on("input", ({ from, m }) => window.lat.push({ seat: from.seat, k: m.k, id: m.id, d: m.d, ms: performance.timeOrigin + performance.now() - m.ms }));
utopia.live.on("join", ({ player }) => (document.getElementById("t").textContent += " " + player.name));
utopia.live.host({ layout: { title: "Probe", dpad: true, buttons: [{ id: "a", label: "A" }] }, max: 8 });
</script>`);
const board = readFileSync("games/board/index.html");
const make = (name: string, html: Buffer) => {
  const files = [["index.html", html], ["thumb.svg", thumb], ["utopia-game.js", shim]] as const;
  const entry = { name, description: `${name} for the live check`, repo: `https://github.com/${(JSON.parse(readFileSync("brand.json", "utf8")) as { repo: string }).repo}`, commit: "7f625d121bb7acd24c393c6529d42e08344df55c", licence: "MIT", credit: "Utopia project", entry: "index.html", files: files.map(([path, b]) => ({ path, sha256: hex(b), bytes: b.length })), hosts: [], inputs: ["touch"], needs: {}, category: "2D", thumbnail: "thumb.svg" };
  return { id: gameId(entry as never), entry, files: new Map<string, Buffer>(files.map(([p, b]) => [p, b])) };
};
const games = { probe: make("Live probe", probeHtml), board: make("Board", board) };
const serve = async (p: Page) => p.route("https://games.test/**", (r) => {
  const [, name, rest] = /^https:\/\/games\.test\/(\w+)\/(.*)$/.exec(r.request().url())!, g = games[name as keyof typeof games], f = rest.startsWith("files/") ? g.files.get(rest.slice(6)) : undefined;
  const cors = { "access-control-allow-origin": "*" };
  return rest === "entry.json" ? r.fulfill({ status: 200, headers: { ...cors, "content-type": "application/json" }, body: JSON.stringify(g.entry) }) : f ? r.fulfill({ status: 200, headers: cors, body: f }) : r.fulfill({ status: 404 });
});

const ok: string[] = [], bad: string[] = [], notes: string[] = [];
const expect = (name: string, pass: boolean, detail = "") => (pass ? ok : bad).push(detail ? `${name} (${detail})` : name);
const errors: string[] = [];
const pct = (xs: number[], q: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(q * xs.length))] ?? NaN;
const game = (p: Page): Frame => p.frames().find((f) => f !== p.mainFrame())!;

const browser = await chromium.launch({ args: ["--disable-features=WebRtcHideLocalIpsWithMdns", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });

async function session(scheme: "light" | "dark", shots: boolean) {
  const mk = async (w: number, h: number) => { const c = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: scheme }); const p = await c.newPage(); p.on("pageerror", (e) => errors.push(`${scheme}: ${e.message}`)); return p; };
  const host = await mk(1440, 900);
  await serve(host);
  // this device's relay: pair it like a person would, with the sync link in the one box
  await host.goto(`${web}/find`, { waitUntil: "load" });
  await host.getByRole("textbox", { name: /Search, ask or create/ }).fill(`utopia-sync:${JSON.stringify({ relay, code: "0123-4567-89ab-cdef-0123-4567" })}`);
  await host.keyboard.press("Enter");
  await host.waitForURL(/settings\/storage/);
  const pads = await Promise.all([1, 2, 3, 4].map(() => mk(375, 812)));
  const names = ["Ana", "Bo", "Cy", "Di"];

  const open = async (which: keyof typeof games) => {
    await host.goto(`${web}/game/${games[which].id}?url=${encodeURIComponent(`https://games.test/${which}/entry.json`)}`, { waitUntil: "load" });
    await host.getByRole("button", { name: /Add and play|^Play$/ }).click();
    await host.locator("iframe[title=Game]").waitFor();
  };
  const codeOf = async () => { const t = host.getByLabel("Code", { exact: true }); await t.waitFor(); return ((await t.textContent()) ?? "").trim(); };
  const letIn = async (code: string) => {
    await Promise.all(pads.map(async (p, i) => {
      await p.goto(`${web}/play/${code}?relay=${encodeURIComponent(relay!)}`, { waitUntil: "load" });
      await p.getByLabel("Your name").fill(names[i]);
      await p.getByRole("button", { name: "Join" }).click();
    }));
    for (let i = 0; i < 4; i++) { const b = host.getByRole("button", { name: "Let in" }).first(); await b.waitFor(); await b.click(); await host.waitForTimeout(150); }
    await Promise.all(pads.map((p) => p.locator("header b").waitFor({ timeout: 20000 })));
  };
  const hostShot = async (name: string) => { if (!shots) return; for (const w of [1440, 375]) { await host.setViewportSize({ width: w, height: w === 375 ? 812 : 900 }); await host.waitForTimeout(500); await host.screenshot({ path: `${out}/host-${name}-${w}-${scheme}.png` }); } await host.setViewportSize({ width: 1440, height: 900 }); };
  const padShot = async (name: string, i = 0) => { if (!shots) return; for (const w of [375, 1440]) { await pads[i].setViewportSize({ width: w, height: w === 375 ? 812 : 900 }); await pads[i].waitForTimeout(400); await pads[i].screenshot({ path: `${out}/controller-${name}-${w}-${scheme}.png` }); } await pads[i].setViewportSize({ width: 375, height: 812 }); };

  // ---- 1. the probe game: latency from four phones
  await open("probe");
  const code = await codeOf();
  expect(`${scheme}: the host shows a code like ABCD-EFGH-JKMN`, /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){2}$/.test(code), code);
  expect(`${scheme}: the host shows a QR code`, (await host.locator('[role="img"] svg').count()) === 1);
  await hostShot("invite");
  await letIn(code);
  expect(`${scheme}: all four controllers were let in and show the game's layout`, (await Promise.all(pads.map((p) => p.getByRole("button", { name: "A", exact: true }).isVisible()))).every(Boolean));
  expect(`${scheme}: the host bar counts four players`, await host.getByText("4 players").isVisible());
  await padShot("probe");
  const g = game(host);
  const N = 25;
  for (let n = 0; n < N; n++) {
    await Promise.all(pads.map(async (p) => {
      const b = (await p.getByRole("button", { name: "A", exact: true }).boundingBox())!;
      await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await p.mouse.down();
      await p.waitForTimeout(8);
      await p.mouse.up();
    }));
    await host.waitForTimeout(25);
  }
  await host.waitForTimeout(300);
  const lat = (await g.evaluate(() => (window as unknown as { lat: { seat: number; k: string; ms: number }[] }).lat)).filter((x) => x.k === "btn");
  const ms = lat.map((x) => x.ms), seats = new Set(lat.map((x) => x.seat));
  expect(`${scheme}: every press and release arrived (4 players x ${N} x 2)`, lat.length === 4 * N * 2, String(lat.length));
  expect(`${scheme}: input from all four seats`, seats.size === 4);
  const med = pct(ms, 0.5), p95 = pct(ms, 0.95), max = Math.max(...ms);
  notes.push(`${scheme}: input latency over ${ms.length} presses from 4 phones: median ${med.toFixed(1)} ms, p95 ${p95.toFixed(1)} ms, max ${max.toFixed(1)} ms`);
  expect(`${scheme}: median input latency under 25 ms`, med < 25, `${med.toFixed(1)} ms`);
  expect(`${scheme}: 95th percentile input latency under 50 ms`, p95 < 50, `${p95.toFixed(1)} ms`);
  expect(`${scheme}: a controller shows its round trip`, /\d+ ms/.test((await pads[0].locator("header").textContent()) ?? ""));
  await host.getByRole("button", { name: "End" }).click();
  await pads[0].getByText("You're out").waitFor();
  expect(`${scheme}: ending the room tells the phones`, (await pads[0].getByRole("alert").textContent())?.includes("host closed the room") ?? false);

  // ---- 2. Board with phones as hands
  await open("board");
  await game(host).getByRole("button", { name: /Phones as hands/ }).click();
  const code2 = await codeOf();
  await letIn(code2);
  expect(`${scheme}: Board lists the four phones`, (await Promise.all(names.map((n) => game(host).locator(".plist").getByText(n).count()))).every((c) => c === 1));
  await game(host).getByRole("button", { name: "Start" }).click();
  await Promise.all(pads.map((p) => p.getByRole("heading").waitFor()));
  const title = (i: number) => pads[i].getByRole("heading").textContent();
  expect(`${scheme}: seat 0's phone is live, the others wait`, /^Your move/.test((await title(0)) ?? "") && /^Waiting for Ana/.test((await title(1)) ?? ""));
  expect(`${scheme}: seat 0 can tap all 37 tiles, seat 1 none`, (await pads[0].locator("button:not([disabled])[aria-label]").count()) >= 37 && (await pads[1].locator("button[aria-label]:not([disabled])").count()) <= 2);
  await padShot("board", 0);
  await hostShot("board-lobby");
  const tile = pads[0].getByRole("button", { name: "18", exact: true }).or(pads[0].locator("div[style*='aspect-ratio'] button").nth(18)).first();
  await tile.click();
  await host.waitForTimeout(300);
  const sel = await game(host).evaluate(() => (window as unknown as { __bi: { app: { sel: number } } }).__bi.app.sel);
  expect(`${scheme}: the first tap on a phone previews the move on the board`, sel === 18, String(sel));
  await tile.click();
  await game(host).waitForFunction(() => (window as unknown as { __bi: { app: { state: { moves: number[] } } } }).__bi.app.state.moves.length === 1);
  expect(`${scheme}: the second tap confirms it: the board has the move`, true);
  await Promise.all([pads[1].getByRole("heading", { name: /^Your move/ }).waitFor(), pads[0].getByRole("heading", { name: /^Waiting for Bo/ }).waitFor()]);
  expect(`${scheme}: the next phone's map goes live and the first one dims`, true);
  await pads[2].locator("div[style*='aspect-ratio'] button").nth(5).dispatchEvent("pointerdown"); // a tap out of turn is dropped
  await host.waitForTimeout(300);
  expect(`${scheme}: a tap out of turn does nothing`, (await game(host).evaluate(() => (window as unknown as { __bi: { app: { state: { moves: number[] } } } }).__bi.app.state.moves.length)) === 1);
  await hostShot("board");
  await padShot("board-after", 1);
  for (const p of pads) await p.context().close();
  await host.context().close();
}

try {
  await session("light", true);
  await session("dark", true);
} catch (e) {
  bad.push(`crashed: ${(e as Error).message.split("\n").slice(0, 4).join(" / ")}`);
} finally {
  await browser.close();
  kids.forEach((k) => k.kill());
}
expect("no page errors", !errors.length, errors.slice(0, 3).join(" | "));
ok.forEach((n) => console.log(`  ✓ ${n}`));
bad.forEach((n) => console.log(`  ✗ ${n}`));
notes.forEach((n) => console.log(`  ${n}`));
console.log(`${ok.length}/${ok.length + bad.length} passed`);
process.exit(bad.length ? 1 : 0);
