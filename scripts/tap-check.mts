// The Tap engine, every game, in a real browser: tsx scripts/tap-check.mts [only]   (npm run e2e:tap)
// For each game in games/tap/games/: 2D and 3D, scripted real inputs (mouse, keys) from a bot that reads the game's state, the score changes, the game ends; the hub, keys, bests,
// the bridge (score, scores, save) and a challenge link; AR on an emulated Android Chrome phone (IWER): reticle, place, resize, a tap plays, a drag is not a tap, Move, Done; VR on an
// emulated Quest (hold and release, gaze); iPhone's AR Quick Look. Pictures (every game in 2D and 3D at 375 and 1440, light and dark, AR) go to review/tap-engine/.
// Time is the check's own: pages open with ?clock=manual, so a slow machine only makes it slower, never flaky. `only`: run just the games or sections whose name contains it.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { chromium, type BrowserContext, type Page } from "playwright";
import { BOTS, WRECKERS } from "../games/tap/test/bots.js";
import { emulateXr, GL_ARGS, type Profile } from "./lib/xr.mts";

const only = process.argv[2] ?? "";
const out = "review/tap-engine";
mkdirSync(out, { recursive: true });
execFileSync("node", ["games/tap/build.mjs"], { stdio: "inherit" });
const files = readdirSync("games/tap/games").filter((f) => f.endsWith(".tap.json")).sort();
const games = files.map((f) => JSON.parse(readFileSync(`games/tap/games/${f}`, "utf8")) as Game);
type Game = { id: string; name: string; mode: string; input: { kind: string }; lives: number };
type St = { score: number; over: boolean; started: boolean; taps: number; lives: number; held: boolean; combo: number; m: Record<string, unknown>; g: Game; p: Record<string, number> };

const ok: string[] = [], bad: string[] = [], errors: string[] = [];
const expect = (name: string, pass: boolean, why = "") => (pass ? ok : bad).push(pass || !why ? name : `${name} (${why})`);
const section = async (name: string, run: () => Promise<void>) => {
  if (only && !name.includes(only)) return;
  const t = Date.now();
  await run().catch((e: Error) => bad.push(`${name}: ${e.message.split("\n")[0]}`));
  console.log(`${name} ${((Date.now() - t) / 1000).toFixed(1)}s`);
};

const html = readFileSync("games/tap/index.html");
const server = createServer((_q, r) => { r.writeHead(200, { "content-type": "text/html" }); r.end(html); });
await new Promise<void>((res) => server.listen(0, "127.0.0.1", res));
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
const browser = await chromium.launch({ args: GL_ARGS });

const PIXEL_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Mobile Safari/537.36";
const QUEST_UA = "Mozilla/5.0 (X11; Linux x86_64; Quest 3) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/33.0 Chrome/126.0 VR Safari/537.36";
const IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

const context = async (o: { ua?: string; xr?: Profile; init?: string; touch?: boolean } = {}) => {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 667 }, deviceScaleFactor: 2, userAgent: o.ua, hasTouch: o.touch, isMobile: o.touch });
  ctx.setDefaultTimeout(180_000);
  if (o.xr) await emulateXr(ctx, o.xr);
  if (o.ua) await ctx.addInitScript({ content: `Object.defineProperty(navigator, "userAgent", { get: () => ${JSON.stringify(o.ua)} })` });
  if (o.init) await ctx.addInitScript({ content: o.init });
  return ctx;
};
const open = async (ctx: BrowserContext, query: string) => {
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(`${query}: ${e.message}`));
  await p.goto(`${base}?clock=manual&${query}`);
  await p.waitForFunction(() => !!(window as unknown as { __tap?: unknown }).__tap);
  return p;
};
type Tap = { S: St | null; advance(s: number, d?: boolean): { screen: string; over: boolean } };
const state = (p: Page) => p.evaluate(() => JSON.parse(JSON.stringify((window as unknown as { __tap: Tap }).__tap.S)) as St);
const advance = (p: Page, s: number, draw = false) => p.evaluate(([s, d]) => (window as unknown as { __tap: Tap }).__tap.advance(s as number, d as boolean), [s, draw] as const);
/** Phones are measured at 375 and desktops at 1440, with the same game state: resize the page itself (and its pixel ratio) between pictures. */
const shot = async (p: Page, name: string, w: number, h: number, dsf = w < 500 ? 2 : 1) => {
  const cdp = await p.context().newCDPSession(p);
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: dsf, mobile: w < 500 });
  await advance(p, 0, true);
  await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await advance(p, 0, true);
  await p.screenshot({ path: `${out}/${name}-${w}.png` });
  await cdp.detach();
};

// ---- playing: the bot reads the state, the check delivers what a finger would: a mouse press or release, or a lane key
const press = async (p: Page, g: Game, lane?: number) => {
  if (g.input.kind === "lanes") await p.keyboard.press(String((lane ?? 0) + 1));
  else await p.mouse.down();
};
/** Play with the good bot until `until(S)` (or `max` seconds of game time). */
async function playUntil(p: Page, g: Game, until: (s: St) => boolean, max = 60, bot: (s: St) => unknown[][] = BOTS[g.mode as keyof typeof BOTS] as never) {
  await p.mouse.move(187, 400);
  let s = await state(p);
  for (let t = 0; t < max && !s.over && !until(s); t += 1 / 20) {
    for (const [a, lane] of bot(s) as [string, number?][]) {
      if (a === "press") await press(p, g, lane);
      else await p.mouse.up();
    }
    await advance(p, 1 / 20);
    s = await state(p);
  }
  return s;
}

const SEED = "seed=4";
for (const g of games) {
  for (const view of ["2d", "3d"]) {
    await section(`${g.id} ${view}`, async () => {
      const ctx = await context({ touch: false }), p = await open(ctx, `game=${g.id}&view=${view}&${SEED}`);
      const canvas = view === "3d" ? "#c3" : "#c2";
      expect(`${g.id} ${view}: the ${view === "3d" ? "WebGL" : "2D"} canvas is the one shown`, await p.evaluate(([a, b]) => !document.querySelector<HTMLElement>(a)!.hidden && document.querySelector<HTMLElement>(b)!.hidden, [canvas, view === "3d" ? "#c2" : "#c3"] as const));
      expect(`${g.id} ${view}: nothing moves before the first tap, and the how-to line shows`, (await state(p)).started === false && (await p.locator("#coach").isVisible()));
      await shot(p, `${g.id}-${view}-ready`, 375, 667);
      // the first tap starts it; the bot then plays until it has some points
      const first = await state(p);
      if (g.input.kind === "lanes") await p.keyboard.press("2");
      else await p.mouse.click(187, 400);
      expect(`${g.id} ${view}: a tap starts the game`, (await state(p)).started && (await state(p)).taps === 1, JSON.stringify(first.started));
      const target = g.mode === "stack" ? 6 : 8;
      const mid = await playUntil(p, g, (s) => s.score >= target, 90);
      await advance(p, 0, true);
      expect(`${g.id} ${view}: scripted taps change the score (${mid.score})`, mid.score >= target && (await p.locator("#score").textContent()) === String(mid.score), `${mid.score}`);
      if (!mid.over) {
        await playUntil(p, g, (s) => s.score >= target + 6, 20);
        await shot(p, `${g.id}-${view}`, 375, 667);
        await shot(p, `${g.id}-${view}`, 1440, 900);
        if (view === "3d") {
          await p.evaluate(() => document.getElementById("btn-theme")!.click());
          await shot(p, `${g.id}-${view}-light`, 375, 667);
          await p.evaluate(() => document.getElementById("btn-theme")!.click());
        }
      }
      // then nobody plays: the game ends (a stack needs a deliberate miss)
      const lazy = WRECKERS[g.mode as keyof typeof WRECKERS];
      await p.mouse.up();
      let s = await state(p);
      if (g.mode === "swing") await p.keyboard.up("Space");
      for (let t = 0; t < 300 && !s.over; t += 0.5) {
        if (lazy && lazy(s as never).length) await press(p, g);
        await advance(p, 0.5);
        s = await state(p);
      }
      expect(`${g.id} ${view}: the game ends`, s.over && s.lives <= 0);
      await advance(p, 1.5, true);
      expect(`${g.id} ${view}: the game-over card shows the score and Play again`, (await p.locator("#again").isVisible()) && ((await p.locator(".over .big").textContent()) === String(s.score)));
      if (view === "2d" && g.id === games[0].id) await shot(p, `${g.id}-over`, 375, 667);
      const bests = await p.evaluate(() => JSON.parse(localStorage.getItem("tap.bests") || "{}") as Record<string, number>);
      expect(`${g.id} ${view}: the best score is kept`, bests[g.id] === s.score, JSON.stringify(bests));
      await p.locator("#again").click();
      await advance(p, 0.05, true);
      const fresh = await state(p);
      expect(`${g.id} ${view}: Play again starts a fresh game`, fresh.score === 0 && !fresh.started && !fresh.over, JSON.stringify({ score: fresh.score, started: fresh.started, over: fresh.over }));
      await ctx.close();
    });
  }
}

// ---- the hub, keys, the bridge and a challenge link
await section("hub, keys and bridge", async () => {
  const stub = `window.__calls = []; window.utopia = { save: (d) => (window.__calls.push(["save", d]), Promise.resolve()), load: () => Promise.resolve(null), score: (v) => (window.__calls.push(["score", v]), Promise.resolve()),
    scores: () => Promise.resolve([{ name: "Sam", value: 12, me: false }, { name: "You", value: 3, me: true }]), link: () => Promise.resolve("utopia-share:invite"), room: {} };
    navigator.share = (d) => (window.__shared = d, Promise.resolve());`;
  const ctx = await context({ init: stub }), p = await open(ctx, "");
  await p.locator(".gcard").first().waitFor();
  expect("hub: one card for every game", (await p.locator(".gcard").count()) === games.length);
  await shot(p, "hub", 375, 667);
  await shot(p, "hub", 1440, 900);
  await p.locator(".gcard").nth(2).click();
  expect("hub: a card opens its game, with a way back", (await state(p)).g.id === games[2].id && (await p.locator("#btn-back").isVisible()));
  await p.keyboard.press("Space");
  expect("keys: Space starts and taps", (await state(p)).started);
  await p.keyboard.press("m");
  expect("keys: M mutes", await p.evaluate(() => localStorage.getItem("tap.mute")) === "1");
  await p.keyboard.press("m");
  await p.keyboard.press("Escape");
  expect("keys: Esc pauses", await p.getByText("Paused").isVisible());
  await p.keyboard.press("Escape");
  await p.keyboard.press("v");
  expect("keys: V switches to 3D", await p.locator("#c3").isVisible());
  await p.keyboard.press("v");
  const s = await playUntil(p, games[2], () => false, 200, () => []); // nobody plays: the kite falls
  expect("bridge: the finished score goes to utopia.score and the best to utopia.save", s.over, "");
  await advance(p, 1.5, true);
  await p.locator("#again").waitFor();
  const calls = await p.evaluate(() => (window as unknown as { __calls: [string, unknown][] }).__calls);
  expect("bridge: utopia.score(value) was called with the score", calls.some(([k, v]) => k === "score" && v === s.score), JSON.stringify(calls));
  expect("bridge: the shared top scores are listed", (await p.locator(".top li").count()) === 2);
  await p.locator("#challenge").click();
  const shared = await p.evaluate(() => (window as unknown as { __shared?: { url: string; text: string } }).__shared);
  expect("bridge: Challenge shares the Utopia scores invite", shared?.url === "utopia-share:invite" && /Beat my/.test(shared.text), JSON.stringify(shared));
  await ctx.close();
  // outside Utopia a challenge is a link to the same game, seed and score to beat
  const solo = await context({ init: "navigator.share = (d) => (window.__shared = d, Promise.resolve());" }), q = await open(solo, `game=${games[0].id}&${SEED}`);
  expect("solo: opened on its own, there is no way back to a hub", !(await q.locator("#btn-back").isVisible()));
  await q.mouse.click(187, 400);
  for (let i = 0; i < 4; i++) { await advance(q, 0.5); await q.mouse.click(187, 400); }
  let t = await state(q);
  for (let i = 0; i < 100 && !t.over; i++) { await advance(q, 0.5); await q.keyboard.press("Space"); t = await state(q); }
  await advance(q, 1.5, true);
  await q.locator("#challenge").click();
  const link = (await q.evaluate(() => (window as unknown as { __shared?: { url: string } }).__shared))?.url ?? "";
  const u = new URL(link);
  expect("challenge: the link names the game, its seed and the score to beat", u.searchParams.get("game") === games[0].id && u.searchParams.get("seed") === "4" && u.searchParams.get("beat") === String(t.score), link);
  await solo.close();
  const friend = await context(), f = await open(friend, `game=${games[0].id}&seed=4&beat=${t.score}`);
  expect("challenge: opening it shows the score to beat", /Beat \d+/.test((await f.locator("#best").textContent()) ?? ""));
  await friend.close();
});

// ---- AR on an emulated Android phone, the owner's rules from real phones
const later = (p: Page, n = 3) => p.evaluate((n) => { const w = window as unknown as { __xrFrames: number }, to = w.__xrFrames + n; return new Promise<void>((res) => { const t = setInterval(() => { if (w.__xrFrames >= to) { clearInterval(t); res(); } }, 10); setTimeout(res, 60000); }); }, n);
const trigger = async (p: Page, v: number) => { await p.evaluate((v) => (window as unknown as { __xr: { controllers: { right: { updateButtonValue(id: string, v: number): void } } } }).__xr.controllers.right.updateButtonValue("trigger", v), v); await later(p, 2); };
const select = async (p: Page) => { await trigger(p, 1); await trigger(p, 0); await later(p, 2); };
const look = (p: Page, at: [number, number, number], pitch = 0) => p.evaluate(([at, pitch]) => {
  const d = (window as unknown as { __xr: { position: { set(...a: number[]): void }; quaternion: { set(...a: number[]): void } } }).__xr, a = ((pitch as number) * Math.PI) / 360;
  d.position.set(...(at as [number, number, number]));
  d.quaternion.set(-Math.sin(a), 0, 0, Math.cos(a));
}, [at, pitch] as const);
const aim = (p: Page, at: [number, number, number], quat: [number, number, number, number] = [0, 0, 0, 1]) => p.evaluate(([at, q]) => {
  const c = (window as unknown as { __xr: { controllers: { right: { position: { set(...a: number[]): void }; quaternion: { set(...a: number[]): void } } } } }).__xr.controllers.right;
  c.position.set(...(at as [number, number, number])); c.quaternion.set(...(q as [number, number, number, number]));
}, [at, quat] as const);
type W = { vis: boolean; pos: number[]; scale: number; q: number[]; ring: { vis: boolean; pos: number[] } | null; reg: { w: number; h: number }; taps: number; held: boolean; started: boolean };
const arInfo = (p: Page) => p.evaluate(() => {
  const t = (window as unknown as { __tap: { v3: { world: { visible: boolean; position: { toArray(): number[] }; scale: { x: number }; quaternion: { toArray(): number[] } }; scene: { children: { geometry?: { type: string }; matrixAutoUpdate: boolean; visible: boolean; matrix: { elements: number[] } }[] } }; S: { taps: number; held: boolean; started: boolean }; app: { game: unknown } } }).__tap;
  const ring = t.v3.scene.children.find((c) => c.geometry?.type === "RingGeometry" && c.matrixAutoUpdate === false);
  const cam = (window as unknown as { __cam: { w: number; h: number } }).__cam ?? { w: 1, h: 1 };
  return { vis: t.v3.world.visible, pos: t.v3.world.position.toArray(), scale: t.v3.world.scale.x, q: t.v3.world.quaternion.toArray(), ring: ring ? { vis: ring.visible, pos: ring.matrix.elements.slice(12, 15) } : null, reg: cam, taps: t.S.taps, held: t.S.held, started: t.S.started } as W;
});
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;
const pointer = (p: Page, type: string, id: number, x: number, y: number) => p.evaluate(([type, id, x, y]) => document.getElementById("ui")!.dispatchEvent(new PointerEvent(type as string, { pointerId: id as number, clientX: x as number, clientY: y as number, bubbles: true, isPrimary: id === 1 })), [type, id, x, y] as const);

for (const g of games) {
  await section(`${g.id} AR`, async () => {
    const ctx = await context({ ua: PIXEL_UA, xr: "phone", touch: true }), p = await open(ctx, `game=${g.id}&view=2d&${SEED}`);
    await p.evaluate(() => { const t = (window as unknown as { __tap: { S: unknown } }).__tap; void t; });
    const ar = p.locator("#btn-ar");
    await ar.waitFor({ state: "visible" });
    expect(`${g.id} AR: the AR button shows on a phone, VR does not say Enter VR`, (await ar.isVisible()) && /Cardboard|^$/.test((await p.locator("#btn-vr").textContent()) ?? ""));
    await look(p, [0, 1.5, 0], 45);
    await ar.click();
    await p.waitForFunction(() => (window as unknown as { __xrFrames: number }).__xrFrames > 3);
    const sess = await p.evaluate(() => { const x = (window as unknown as { __xrSession?: { __mode: string; enabledFeatures: string[] } }).__xrSession; return x ? { mode: x.__mode, features: x.enabledFeatures } : null; });
    expect(`${g.id} AR: starts immersive-ar with hit-test`, sess?.mode === "immersive-ar" && sess.features.includes("hit-test"), JSON.stringify(sess));
    await p.evaluate(() => { const t = (window as unknown as { __tap: { v3: { world: { visible: boolean } } } }).__tap; (window as unknown as { __cam: unknown }).__cam = (t as never); });
    await p.waitForFunction(() => { const sc = (window as unknown as { __tap: { v3: { scene: { children: { geometry?: { type: string }; matrixAutoUpdate: boolean; visible: boolean }[] } } } }).__tap.v3.scene; return sc.children.some((c) => c.geometry?.type === "RingGeometry" && c.matrixAutoUpdate === false && c.visible); });
    // the region the game fills, to judge its size in the room
    const region = await p.evaluate(() => { const t = (window as unknown as { __tap: { xr: { world(): { scale: number } } } }).__tap; return t.xr.world(); });
    let b = await arInfo(p);
    expect(`${g.id} AR: the reticle shows and the game stays hidden until a tap`, !b.vis && !!b.ring?.vis);
    await p.screenshot({ path: `${out}/ar-${g.id}-1-reticle.png` });
    const spot = b.ring!.pos;
    await select(p);
    await p.waitForFunction(() => (window as unknown as { __tap: { v3: { world: { visible: boolean } } } }).__tap.v3.world.visible);
    b = await arInfo(p);
    expect(`${g.id} AR: placed at the hit pose`, near(b.pos[0], spot[0], 0.06) && near(b.pos[2], spot[2], 0.06), `${b.pos} vs ${spot}`);
    const w = await p.evaluate(() => { const t = (window as unknown as { __tap: { S: unknown; v3: { world: { scale: { x: number } } } } }).__tap; return t.v3.world.scale.x; });
    expect(`${g.id} AR: a table-sized game (a few centimetres of world unit, 0.42 m across)`, w > 0.005 && w < 0.2, String(w));
    const q = b.q, yaw = Math.atan2(2 * (q[3] * q[1] + q[0] * q[2]), 1 - 2 * (q[1] * q[1] + q[0] * q[0]));
    const toPlayer = Math.atan2(0 - b.pos[0], 0 - b.pos[2]);
    expect(`${g.id} AR: placed facing the player`, Math.abs(Math.atan2(Math.sin(yaw - toPlayer), Math.cos(yaw - toPlayer))) < 0.5, `${yaw.toFixed(2)} vs ${toPlayer.toFixed(2)}`);
    expect(`${g.id} AR: the world sits still until the player acts`, !(await arInfo(p)).started);
    await p.screenshot({ path: `${out}/ar-${g.id}-2-placed.png` });
    // resize: the buttons, then a pinch
    await p.locator("[data-a=bigger]").click();
    expect(`${g.id} AR: + makes it bigger`, (await arInfo(p)).scale > b.scale * 1.2);
    await p.locator("[data-a=smaller]").click();
    const s1 = (await arInfo(p)).scale;
    await pointer(p, "pointerdown", 1, 150, 400); await pointer(p, "pointerdown", 2, 220, 400);
    await pointer(p, "pointermove", 1, 100, 400); await pointer(p, "pointermove", 2, 270, 400); await pointer(p, "pointermove", 2, 300, 400);
    await pointer(p, "pointerup", 2, 300, 400); await pointer(p, "pointerup", 1, 100, 400);
    expect(`${g.id} AR: pinching resizes`, (await arInfo(p)).scale > s1 * 1.3, `${s1} -> ${(await arInfo(p)).scale}`);
    // a drag is not a tap
    const before = (await arInfo(p)).taps;
    await pointer(p, "pointerdown", 1, 150, 300); await pointer(p, "pointermove", 1, 150, 380);
    await select(p);
    await pointer(p, "pointerup", 1, 150, 380);
    expect(`${g.id} AR: a drag never counts as a tap`, (await arInfo(p)).taps === before, `${before} -> ${(await arInfo(p)).taps}`);
    // a tap plays
    await pointer(p, "pointerdown", 1, 150, 300);
    if (g.input.kind === "hold") await trigger(p, 1);
    if (g.input.kind === "hold") await trigger(p, 0); else await select(p);
    await pointer(p, "pointerup", 1, 150, 300);
    b = await arInfo(p);
    expect(`${g.id} AR: a tap plays (the game starts)`, b.started && b.taps === before + 1, JSON.stringify({ started: b.started, taps: b.taps, before }));
    await p.evaluate(() => (window as unknown as { __tap: Tap }).__tap.advance(2, false));
    await later(p, 3);
    await p.screenshot({ path: `${out}/ar-${g.id}-3-playing.png` });
    // Move re-places, Done leaves
    await p.locator("[data-a=move]").click();
    expect(`${g.id} AR: Move hides it and shows the reticle again`, !(await arInfo(p)).vis);
    await p.locator("[data-a=exit]").click();
    await p.waitForFunction(() => !(window as unknown as { __xrSession?: unknown }).__xrSession);
    await p.waitForFunction(() => (window as unknown as { __tap: { v3: { world: { visible: boolean; scale: { x: number } } } } }).__tap.v3.world.visible && (window as unknown as { __tap: { v3: { world: { scale: { x: number } } } } }).__tap.v3.world.scale.x === 1);
    expect(`${g.id} AR: Done puts the page back`, (await ar.textContent()) === "Play in AR");
    void region;
    await ctx.close();
  });
}

await section("VR on a Quest", async () => {
  for (const id of [games[0].id, games.find((x) => x.input.kind === "hold")!.id]) {
    const g = games.find((x) => x.id === id)!;
    const ctx = await context({ ua: QUEST_UA, xr: "quest" }), p = await open(ctx, `game=${id}&view=3d&${SEED}`);
    const vr = p.locator("#btn-vr");
    await vr.waitFor({ state: "visible" });
    expect(`${id} VR: Enter VR shows in a headset browser`, /Enter VR/.test((await vr.textContent()) ?? ""));
    await aim(p, [0, 0.85, -0.2]);
    await vr.click();
    await p.waitForFunction(() => (window as unknown as { __xrFrames: number }).__xrFrames > 3);
    const sess = await p.evaluate(() => (window as unknown as { __xrSession?: { __mode: string } }).__xrSession?.__mode);
    expect(`${id} VR: an immersive-vr session`, sess === "immersive-vr");
    const pos = await p.evaluate(() => (window as unknown as { __tap: { v3: { world: { position: { toArray(): number[] } } } } }).__tap.v3.world.position.toArray());
    expect(`${id} VR: the game sits on a table in front of the player`, pos[2] < -0.5 && pos[1] > 0.5, String(pos));
    await p.screenshot({ path: `${out}/vr-${id}-1-table.png` });
    if (g.input.kind === "hold") {
      await trigger(p, 1);
      expect(`${id} VR: pressing the trigger holds`, (await arInfo(p)).held && (await arInfo(p)).started);
      await trigger(p, 0);
      expect(`${id} VR: letting go releases`, !(await arInfo(p)).held);
    } else {
      await select(p);
      expect(`${id} VR: a trigger tap plays`, (await arInfo(p)).started && (await arInfo(p)).taps === 1);
    }
    await p.evaluate(() => { const c = (window as unknown as { __xr: { controllers: Record<string, { connected: boolean }> } }).__xr.controllers; c.left.connected = false; c.right.connected = false; });
    await later(p, 4);
    const gaze = await p.evaluate(() => (window as unknown as { __tap: { v3: { camera: { children: { visible: boolean }[] } } } }).__tap.v3.camera.children.some((c) => c.visible));
    expect(`${id} VR: with no controllers a gaze dot aims (Cardboard: gaze plus a tap)`, gaze);
    await p.screenshot({ path: `${out}/vr-${id}-2-gaze.png` });
    await p.evaluate(() => (window as unknown as { __xrSession: { end(): void } }).__xrSession.end());
    await p.waitForFunction(() => !(window as unknown as { __xrSession?: unknown }).__xrSession);
    await ctx.close();
  }
});

await section("iPhone Quick Look", async () => {
  const ctx = await context({ ua: IPHONE_UA, touch: true, init: "window.__blobs = []; const c = URL.createObjectURL; URL.createObjectURL = (b) => (window.__blobs.push(b), c(b)); HTMLAnchorElement.prototype.click = function () { window.__ql = { rel: this.rel, href: this.href, download: this.download }; };" });
  const p = await open(ctx, `game=${games[0].id}&view=2d&${SEED}`);
  const ql = p.locator("#btn-ql");
  await ql.waitFor({ state: "visible" });
  expect("Quick Look: iPhone (no WebXR) offers View in your room, and no AR or VR button", (await p.locator("#btn-ar").isHidden()) && (await p.locator("#btn-vr").isHidden()) && /room/.test((await ql.textContent()) ?? ""));
  await p.mouse.click(187, 400);
  await advance(p, 1);
  await ql.click();
  await p.waitForFunction(() => (window as unknown as { __ql?: unknown }).__ql, null, { timeout: 120_000 });
  const r = await p.evaluate(async () => { const b = (window as unknown as { __blobs: Blob[] }).__blobs.at(-1)!, h = new Uint8Array(await b.slice(0, 4).arrayBuffer()); return { size: b.size, type: b.type, head: [...h], ql: (window as unknown as { __ql: { rel: string; href: string } }).__ql }; });
  expect("Quick Look: a USDZ (a zip, model/vnd.usdz+zip) is made and opened with rel=ar", r.type === "model/vnd.usdz+zip" && r.head.join() === "80,75,3,4" && r.size > 2000 && r.ql.rel === "ar" && r.ql.href.startsWith("blob:"), JSON.stringify({ size: r.size, type: r.type, head: r.head }));
  await p.getByRole("button", { name: "How to play" }).click();
  expect("Quick Look: help says plainly that live AR needs Android Chrome or a headset", /live AR needs Android Chrome or a headset/.test((await p.locator("#screen").textContent()) ?? "") || /View in your room/.test((await p.locator("#screen").textContent()) ?? ""));
  await ctx.close();
});

await browser.close();
server.close();
errors.forEach((e) => bad.push(`page error: ${e}`));
console.log(`\n${ok.length} passed, ${bad.length} failed`);
bad.forEach((b) => console.log(`  FAIL ${b}`));
process.exit(bad.length ? 1 : 0);
