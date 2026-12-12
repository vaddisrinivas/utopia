// Board engine, end to end in a headless browser: for every game in games/board/games it plays a scripted game to the end in 2D, the AI answers from a Web Worker, 3D opens and a piece
// moves with mouse clicks, AR runs through IWER (Meta's WebXR emulator: reticle, place, then a move), and a room is played across browser contexts (host, guest and a spectator).
//   npx tsx scripts/board-check.mts [--only=chess,go-9] [--shots] [--skip=ar,room,3d]      (npm run e2e:board)
// --shots also writes screenshots of every game, 2D and 3D, at 375 and 1440, light and dark, to review/board-plus/.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";

const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1];
const only = arg("only")?.split(","), skip = arg("skip")?.split(",") ?? [], shots = process.argv.includes("--shots"), OUT = "review/board-plus";
execFileSync("node", ["games/board/build.mjs"], { stdio: "inherit" });
execFileSync("npx", ["tsx", "scripts/game-pin.mts", "games/board"], { stdio: "inherit" });
const html = readFileSync("games/board/files/index.html", "utf8"), shim = readFileSync("games/board/files/utopia-game.js", "utf8");
const iwer = readFileSync("node_modules/iwer/build/iwer.min.js", "utf8"), sem = readFileSync("node_modules/@iwer/sem/build/iwer-sem.min.js", "utf8"), living = readFileSync("node_modules/@iwer/sem/captures/living_room.json", "utf8");
const dir = "games/board/games";
const all = readdirSync(dir).filter((f) => f.endsWith(".board.json")).map((f) => JSON.parse(readFileSync(`${dir}/${f}`, "utf8")) as { id: string; name: string; rules?: unknown });
const games = all.filter((g) => !only || only.includes(g.id));

const server = createServer((q, res) => {
  res.setHeader("content-type", q.url?.includes("utopia-game.js") ? "text/javascript" : "text/html");
  res.end(q.url?.includes("utopia-game.js") ? shim : html);
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
const browser: Browser = await chromium.launch({ channel: "chromium" });
let failed = 0;
const ok = (name: string, pass: boolean, extra = "") => { console.log(`${pass ? "ok  " : "FAIL"} ${name}${extra ? ` (${extra})` : ""}`); if (!pass) failed++; };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const T = <X,>(p: Promise<X>, ms: number, what: string) => Promise.race([p, new Promise<never>((_, j) => setTimeout(() => j(new Error(`timed out: ${what}`)), ms))]);

type Bi = { app: { over: boolean; state: { moves: unknown[] } | null; pre: number[]; b3: { pieces: unknown[]; world: { visible: boolean }; cellWorld: (c: number) => number[] } | null; ar: { active: string | null; placed: boolean; reticle: { visible: boolean } } | null; seats: { name: string }[]; doc: { moves: unknown[]; status: string } | null }; legal: () => number[][]; xy3: (c: number) => [number, number] };
type P = Page & { errs: string[] };
const open = async (ctx: BrowserContext, query: string, size = { width: 1280, height: 800 }): Promise<P> => {
  const p = await ctx.newPage();
  await p.setViewportSize(size);
  const errs: string[] = [];
  p.on("pageerror", (e) => errs.push(String(e)));
  p.on("console", (m) => m.type() === "error" && !/GPU stall|WebGL|ReadPixels/.test(m.text()) && errs.push(m.text()));
  await p.goto(`${base}?${query}`, { waitUntil: "commit" });
  await p.waitForFunction(() => (window as unknown as { __bi?: unknown }).__bi, null, { timeout: 30000 });
  return Object.assign(p, { errs });
};
const bi = <X,>(p: Page, f: string) => p.evaluate(`(() => { const b = window.__bi; return ${f}; })()`) as Promise<X>;

/** Scripted games: known short ones where a random game would run long. Cells are y * cols + x. */
const SCRIPT: Record<string, number[][]> = {
  chess: [[53, 45], [12, 28], [54, 38], [3, 39]], // fool's mate: f3 e5 g4 Qh4#
};
const rnd = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

/** Tap a move's cells in the 2D board (the same clicks a finger makes). */
async function tap2d(p: Page, move: number[]) {
  if (move[0] === -1) return p.click("#btn-pass");
  for (let i = 0; i < move.length; i++) {
    const choice = await p.evaluate(() => { const c = document.getElementById("coach")!; return !c.hidden && c.classList.contains("choose"); });
    if (choice) { await p.click(`#coach button[data-i="${move[i]}"]`); continue; }
    await p.evaluate((c) => document.querySelector(`#board2d .hit[data-c="${c}"]`)!.dispatchEvent(new MouseEvent("click", { bubbles: true })), move[i]);
  }
}
const moved = (p: Page, n: number, ms = 8000) => p.waitForFunction((k) => { const b = (window as unknown as { __bi: Bi }).__bi; return b.app.over || (b.app.state?.moves.length ?? 0) > k; }, n, { timeout: ms });
/** Play to the end in pass-and-play, 2D. Returns the number of plies. */
async function playOut(p: Page, id: string, cap = 700) {
  const r = rnd(id.length * 7919), script = SCRIPT[id] ?? [];
  for (let ply = 0; ply < cap; ply++) {
    if (await bi<boolean>(p, "b.app.over")) return ply;
    const legal = await bi<number[][]>(p, "b.legal()");
    let mv: number[] | undefined;
    if (script[ply]) mv = legal.find((m) => m[0] === script[ply][0] && m[1] === script[ply][1]);
    else if (id.startsWith("go") && ply >= 10) mv = [-1];
    else mv = legal[Math.floor(r() * legal.length)];
    if (!mv) throw new Error(`${id}: scripted move ${script[ply]} is not legal at ply ${ply}`);
    const before = await bi<number>(p, "b.app.state.moves.length");
    await tap2d(p, mv);
    await moved(p, before, 5000);
  }
  return -1;
}
/** The quaternion that turns -z towards the point `to`, seen from `from`. */
const aim = (from: number[], to: number[]) => {
  const d = to.map((v, i) => v - from[i]), n = Math.hypot(...d), [x, y, z] = d.map((v) => v / n);
  const m = Math.hypot(y, x, 1 - z) || 1;
  return [y / m, -x / m, 0, (1 - z) / m];
};

// ------------------------------------------------------------ per game: 2D, AI, 3D
for (const g of games.filter((x) => x.rules)) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    const p2 = await open(ctx, `game=${g.id}&auto=pass&n=2&view=2d`);
    const plies = await T(playOut(p2, g.id), 180000, `${g.id} play-out`);
    ok(`${g.id}: a scripted game plays to the end in 2D`, plies > 0 && (await bi<boolean>(p2, "b.app.over")), `${plies} plies`);
    await p2.waitForSelector("#screen:not([hidden]) .end", { timeout: 8000 });
    ok(`${g.id}: the result screen shows`, /wins|draw/i.test(await p2.innerText("#screen")));
    ok(`${g.id}: no page errors in 2D`, p2.errs.length === 0, p2.errs[0]);
    await p2.close();
    for (const size of [{ width: 375, height: 667 }, { width: 1440, height: 900 }]) {
      const pf = await open(ctx, `game=${g.id}&auto=pass&n=2&view=2d`, size);
      const fit = await pf.evaluate(() => { const s = document.querySelector("#board2d svg")!.getBoundingClientRect(), hud = document.getElementById("hud")!.getBoundingClientRect(); return s.left >= -1 && s.right <= innerWidth + 1 && s.bottom <= innerHeight + 1 && s.top >= hud.bottom - 2; });
      ok(`${g.id}: the 2D board fits ${size.width} px wide and clears the HUD`, fit);
      await pf.close();
    }

    // the AI answers, in a Web Worker
    const ai = await open(ctx, `game=${g.id}&auto=solo&level=easy&view=2d`);
    const legal = await bi<number[][]>(ai, "b.legal()");
    await tap2d(ai, legal.find((m) => m[0] >= 0) ?? legal[0]);
    await ai.waitForFunction(() => ((window as unknown as { __bi: Bi }).__bi.app.state?.moves.length ?? 0) >= 2, null, { timeout: 30000 });
    ok(`${g.id}: the AI replies from a Web Worker`, (await ai.evaluate(() => (window as unknown as { __aiWorker?: number }).__aiWorker ?? 0)) > 0);
    await ai.close();

    // 3D: the board draws, and a move is made with real mouse clicks
    if (!skip.includes("3d")) {
      const p3 = await open(ctx, `game=${g.id}&auto=pass&n=2&view=3d`);
      await p3.waitForFunction(() => (window as unknown as { __bi: Bi }).__bi.app.b3, null, { timeout: 30000 });
      await sleep(500);
      const mv3 = (await bi<number[][]>(p3, "b.legal()"))[0], before = await bi<number>(p3, "b.app.state.moves.length");
      for (const c of mv3) {
        if (c < 0) { await p3.click("#btn-pass"); continue; }
        const [x, y] = await bi<[number, number]>(p3, `b.xy3(${c})`);
        await p3.mouse.click(x, y);
        await sleep(120);
      }
      await moved(p3, before, 5000).catch(() => undefined);
      ok(`${g.id}: a move made by tapping the 3D board`, (await bi<number>(p3, "b.app.state.moves.length")) > before);
      ok(`${g.id}: no page errors in 3D`, p3.errs.length === 0, p3.errs[0]);
      await p3.close();
    }
  } catch (e) {
    ok(`${g.id}: ${String(e).split("\n")[0]}`, false);
  }
  await ctx.close();
}

// ------------------------------------------------------------ AR through IWER: reticle, place, move a piece
type Ctl = { updateButtonValue(k: string, v: number): void; position: { set(...a: number[]): void }; quaternion: { set(...a: number[]): void } };
const xr = (p: Page, f: (c: Ctl) => void, ...args: unknown[]) => p.evaluate(`((c, a) => (${f.toString()})(window.__xr.controllers.right, ...a))(0, ${JSON.stringify(args)})`);
if (!skip.includes("ar")) for (const g of games.filter((x) => x.rules)) {
  const ctx = await browser.newContext({ viewport: { width: 900, height: 700 } });
  try {
    await ctx.addInitScript({ content: `${iwer}\n${sem}\n;(() => { const d = new IWER.XRDevice(IWER.metaQuest3); d.installRuntime(); const s = new IWER_SEM.SyntheticEnvironmentModule(); d.installSyntheticEnvironmentModule(s); s.loadEnvironment(${living}); d.position.set(0, 1.5, 0.6); d.quaternion.set(-0.38268, 0, 0, 0.92388); window.__xr = d; })();` });
    const p = await open(ctx, `game=${g.id}&auto=pass&n=2&view=3d`);
    await p.waitForSelector("#btn-ar:not([hidden])", { timeout: 15000 });
    await p.click("#btn-ar");
    await p.waitForFunction(() => (window as unknown as { __bi: Bi }).__bi.app.ar?.active === "ar", null, { timeout: 15000 });
    ok(`${g.id}: AR starts with the board hidden until a tap`, await bi<boolean>(p, "!b.app.b3.world.visible"));
    await p.waitForFunction(() => (window as unknown as { __bi: Bi }).__bi.app.ar!.reticle.visible, null, { timeout: 15000 });
    ok(`${g.id}: the hit-test reticle shows on a surface`, true);
    const press = async () => { await xr(p, (c) => c.updateButtonValue("trigger", 1)); await sleep(150); await xr(p, (c) => c.updateButtonValue("trigger", 0)); await sleep(250); };
    await press();
    await p.waitForFunction(() => { const b = (window as unknown as { __bi: Bi }).__bi; return b.app.ar!.placed && b.app.b3!.world.visible; }, null, { timeout: 8000 });
    ok(`${g.id}: a tap places the board`, true);
    const mv = (await bi<number[][]>(p, "b.legal()"))[0], before = await bi<number>(p, "b.app.state.moves.length");
    for (const c of mv) {
      if (c < 0) continue;
      const to = await bi<number[]>(p, `b.app.b3.cellWorld(${c})`), from = [0.1, 1.2, 0.5];
      await xr(p, (r, f, q) => { r.position.set(...(f as number[])); r.quaternion.set(...(q as number[])); }, from, aim(from, to));
      await sleep(300);
      await press();
    }
    await moved(p, before, 5000).catch(() => undefined);
    ok(`${g.id}: a piece moves by aiming at it, then at a square, in AR`, (await bi<number>(p, "b.app.state.moves.length")) > before);
    ok(`${g.id}: no page errors in AR`, p.errs.length === 0, p.errs[0]);
  } catch (e) {
    ok(`${g.id} AR: ${String(e).split("\n")[0]}`, false);
  }
  await ctx.close();
}

// ------------------------------------------------------------ a room across browser contexts: host, guest and a spectator
const FAKE = `(() => { const rl = window.__rl;
  window.utopia = { fake: true, save: (d) => rl("save", d), load: () => rl("load"), score: (v) => rl("score", v),
    room: { create: () => rl("create"), join: (i) => rl("join", i), get: () => rl("get"), set: (s) => rl("set", s), leave: () => rl("leave"),
      subscribe(fn, ms = 150) { let last = "", stopped = false; const tick = async () => { if (stopped) return; try { const r = await window.utopia.room.get(), s = JSON.stringify(r); if (s !== last) { last = s; fn(r); } } catch {} if (!stopped) setTimeout(tick, ms); }; tick(); return () => { stopped = true; }; } } };
})();`;
const relay = new Map<string, { state: unknown }>();
let invites = 0;
/** One device: its own context, save slot and room membership, talking to the others through `relay` (the same calls utopia-game.js makes). */
const device = async () => {
  const ctx = await browser.newContext({ viewport: { width: 900, height: 700 } });
  let mine = "", slot: unknown = null;
  await ctx.exposeFunction("__rl", async (op: string, arg: unknown) => {
    if (op === "save") return void (slot = arg);
    if (op === "load") return slot;
    if (op === "create") { mine = `invite-${++invites}`; relay.set(mine, { state: {} }); return mine; }
    if (op === "join") { mine = String(arg); if (!relay.has(mine)) throw new Error("No such room"); return null; }
    if (op === "get") return mine ? { state: relay.get(mine)!.state, people: 2, host: false, waiting: false } : null;
    if (op === "set") return void (relay.get(mine)!.state = arg);
    if (op === "leave") mine = "";
    return null;
  });
  await ctx.addInitScript({ content: FAKE });
  return ctx;
};
if (!skip.includes("room")) for (const g of games.filter((x) => x.rules)) {
  const ctxs = [await device(), await device(), await device()];
  try {
    const [host, guest, spec] = [await open(ctxs[0], `game=${g.id}&as=Host`), await open(ctxs[1], `game=${g.id}&as=Guest`), await open(ctxs[2], `game=${g.id}&as=Watcher`)];
    await host.click('[data-a="online"]');
    await host.click('[data-a="create"]');
    await host.waitForSelector(".big-code");
    const invite = await bi<string>(host, "b.app.room.invite()");
    for (const [pg, who] of [[guest, "guest"], [spec, "spectator"]] as const) {
      await pg.click('[data-a="online"]');
      await pg.fill("#code", invite);
      await pg.click('[data-a="join"]');
      if (who === "guest") await pg.waitForSelector(".big-code");
    }
    await host.waitForFunction(() => document.querySelectorAll(".prow").length >= 2, null, { timeout: 8000 });
    await host.click('[data-a="go"]');
    for (const pg of [guest, spec]) await pg.waitForFunction(() => (window as unknown as { __bi: Bi }).__bi.app.state, null, { timeout: 8000 });
    await tap2d(host, (await bi<number[][]>(host, "b.legal()"))[0]);
    await guest.waitForFunction(() => ((window as unknown as { __bi: Bi }).__bi.app.state?.moves.length ?? 0) >= 1, null, { timeout: 8000 });
    await tap2d(guest, (await bi<number[][]>(guest, "b.legal()"))[0]);
    for (const pg of [host, spec]) await pg.waitForFunction(() => ((window as unknown as { __bi: Bi }).__bi.app.state?.moves.length ?? 0) >= 2, null, { timeout: 8000 });
    const status = await spec.innerText("#status");
    ok(`${g.id}: a room plays across contexts (host, guest) and a spectator follows it`, /Watching/.test(status), status.replace(/\n/g, " "));
    ok(`${g.id}: no page errors in the room`, [host, guest, spec].every((x) => x.errs.length === 0), [host, guest, spec].flatMap((x) => x.errs)[0]);
  } catch (e) {
    ok(`${g.id} room: ${String(e).split("\n")[0]}`, false);
  }
  await Promise.all(ctxs.map((c) => c.close()));
}

// ------------------------------------------------------------ screenshots
if (shots) {
  mkdirSync(OUT, { recursive: true });
  for (const g of games) for (const view of g.rules ? ["2d", "3d"] : ["3d"]) for (const w of [375, 1440]) for (const scheme of ["light", "dark"] as const) {
    const size = { width: w, height: w === 375 ? 812 : 900 };
    const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: w === 375 ? 2 : 1, colorScheme: scheme });
    try {
      const p = await open(ctx, `game=${g.id}&auto=pass&n=2&view=${view}&theme=${scheme}`, size);
      if (g.rules) {
        const r = rnd(g.id.length * 31 + 5);
        for (let ply = 0; ply < (g.id.startsWith("go") ? 14 : g.id === "chess" ? 6 : 8); ply++) {
          const legal = (await bi<number[][]>(p, "b.legal()")).filter((m) => m[0] >= 0);
          if (!legal.length || (await bi<boolean>(p, "b.app.over"))) break;
          const before = await bi<number>(p, "b.app.state.moves.length");
          await tap2d(p, legal[Math.floor(r() * legal.length)]);
          await moved(p, before, 5000).catch(() => undefined);
        }
        await sleep(view === "3d" ? 900 : 200);
      } else await sleep(1800);
      await p.screenshot({ path: `${OUT}/${g.id}-${view}-${w}-${scheme}.png` });
    } catch (e) {
      ok(`screenshot ${g.id} ${view} ${w} ${scheme}: ${String(e).split("\n")[0]}`, false);
    }
    await ctx.close();
  }
  for (const w of [375, 1440]) for (const scheme of ["light", "dark"] as const) {
    const size = { width: w, height: w === 375 ? 812 : 900 };
    const ctx = await browser.newContext({ viewport: size, colorScheme: scheme });
    const p = await open(ctx, `theme=${scheme}&view=3d`, size);
    await sleep(900);
    await p.screenshot({ path: `${OUT}/menu-${w}-${scheme}.png` });
    await ctx.close();
  }
}

await browser.close();
server.close();
console.log(failed ? `${failed} check(s) failed` : "board-check: all passed");
process.exit(failed ? 1 : 0);
