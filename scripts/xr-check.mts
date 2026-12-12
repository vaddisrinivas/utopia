// AR and VR in a real browser, with WebXR emulated (Meta's IWER runtime + @iwer/sem rooms): tsx scripts/xr-check.mts [app=http://localhost:8094] [section]
// Needs the web build served: npm run build:web && node scripts/serve.mjs dist 8094. The Board engine is served from games/board/index.html by this script.
// AR first (phones are where AR is used): Scene3D "View in your room" and Board's table placement on an emulated Android Chrome phone, the iPhone path (AR Quick Look: a usdz),
// then VR on an emulated Quest, and last the same pages with no WebXR at all. Pictures go to review/e2e-xr/.
import { mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { chromium, devices, type BrowserContext, type Page } from "playwright";
import { emulateXr, frames, GL_ARGS, type Profile } from "./lib/xr.mts";
import { makeGlb, makeUsdz, usdzProblems } from "./lib/xr-models.mts";

const [url = "http://localhost:8094", only = ""] = process.argv.slice(2); // `only`: run just the sections whose name contains it
const out = "review/e2e-xr";
mkdirSync(out, { recursive: true });
const ok: string[] = [], bad: string[] = [], errors: string[] = [], times: string[] = [];
const expect = (name: string, pass: boolean, why = "") => (pass ? ok : bad).push(pass || !why ? name : `${name} (${why})`);
let now = ""; // the section running, for page errors
const section = async (name: string, run: () => Promise<void>) => {
  if (!name.includes(only)) return;
  now = name;
  const t = Date.now();
  await run().catch((e: Error) => bad.push(`${name}: ${e.message.split("\n").slice(0, 12).join(" | ")}`));
  times.push(`${name} ${((Date.now() - t) / 1000).toFixed(1)}s`);
};
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

const PIXEL_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Mobile Safari/537.36";
const QUEST_UA = "Mozilla/5.0 (X11; Linux x86_64; Quest 3) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/33.0 Chrome/126.0 VR Safari/537.36";
const fixture = JSON.parse(readFileSync("test/fixtures/xr/xr-room.utopia.json", "utf8")) as { name: string; description: string; utopia: object };
const glb = makeGlb(), usdz = makeUsdz();

// Board is a single sealed page: serve it here, on any free port
const board = createServer((_q, r) => { r.writeHead(200, { "content-type": "text/html" }); r.end(readFileSync("games/board/index.html")); });
await new Promise<void>((res) => board.listen(0, "127.0.0.1", res));
const boardUrl = `http://127.0.0.1:${(board.address() as { port: number }).port}/`;

const browser = await chromium.launch({ args: GL_ARGS });
/** A context for one device: emulated WebXR (or none), and the app's first-run intro out of the way. */
const device = async (profile: Profile | null, o: { userAgent?: string; viewport?: { width: number; height: number }; noHitTest?: boolean; arFails?: boolean } = {}) => {
  const ctx = await browser.newContext({ viewport: o.viewport ?? { width: 412, height: 800 }, userAgent: o.userAgent, serviceWorkers: "block" });
  ctx.setDefaultTimeout(90000); // software WebGL is slow, and slower on a busy machine
  await ctx.addInitScript({ content: `window.__name = (f) => f; window.__s3 = () => [...document.querySelectorAll("canvas")].find((c) => c.__scene3d)?.__scene3d; localStorage.setItem("utopia:intro", "1")` });
  if (profile) await emulateXr(ctx, profile, "living_room", o.noHitTest);
  if (o.userAgent) await ctx.addInitScript({ content: `Object.defineProperty(navigator, "userAgent", { get: () => ${JSON.stringify(o.userAgent)} })` }); // IWER sets its headset's own
  if (o.arFails) await ctx.addInitScript({ content: `(() => { const o = XRSystem.prototype.requestSession; XRSystem.prototype.requestSession = function (m, ...a) { return m === "immersive-ar" ? Promise.reject(new DOMException("The runtime for this configuration could not be installed", "NotSupportedError")) : o.call(this, m, ...a); }; })()` });
  await ctx.route("**/catalog/index.json", async (r) => { const res = await r.fetch(), j = (await res.json()) as { apps: unknown[] }; await r.fulfill({ response: res, json: { ...j, apps: [...j.apps, { name: fixture.name, description: fixture.description, utopia: fixture.utopia, url: "apps/xr-room.utopia.json" }] } }); });
  await ctx.route("**/catalog/apps/xr-room.utopia.json", (r) => r.fulfill({ json: fixture }));
  await ctx.route("https://models.xr.test/**", (r) => r.fulfill({ body: r.request().url().endsWith(".glb") ? glb : usdz, headers: { "access-control-allow-origin": "*", "content-type": "application/octet-stream" } }));
  return ctx;
};
const open = async (ctx: BrowserContext, path: string, ready: (p: Page) => Promise<unknown>) => {
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(`[${now}] ${e.message} @ ${(e.stack ?? "").split("\n").slice(1, 5).map((l) => l.trim().replace(/^at /, "").slice(0, 70)).join(" < ")}`));
  await p.goto(path, { waitUntil: "domcontentloaded" });
  const allow = p.getByRole("button", { name: "Allow & open" });
  await Promise.race([allow.waitFor(), ready(p)]).catch(() => undefined);
  if (await allow.count()) await allow.click();
  await ready(p);
  return p;
};
const sceneReady = (p: Page) => p.waitForFunction(() => !!(window as unknown as { __s3: () => unknown }).__s3());
const openScene = (ctx: BrowserContext) => open(ctx, `${url}/app/xr-room`, sceneReady);

// ---- XR input helpers: frames are the clock (await them, never sleep)
const later = (p: Page, n = 3) => p.evaluate((n) => { const w = window as unknown as { __xrFrames: number }, to = w.__xrFrames + n; return new Promise<void>((res) => { const t = setInterval(() => { if (w.__xrFrames >= to) { clearInterval(t); res(); } }, 10); setTimeout(res, 60000); }); }, n);
/** Point the headset: at `[x, y, z]`, looking down `pitch` degrees. */
const look = (p: Page, at: [number, number, number], pitch = 0, yaw = 0) => p.evaluate(([at, pitch, yaw]) => {
  const d = (window as unknown as { __xr: { position: { set(...a: number[]): void }; quaternion: { set(...a: number[]): void } } }).__xr, a = (pitch * Math.PI) / 360, b = (yaw * Math.PI) / 360;
  d.position.set(...at);
  d.quaternion.set(-Math.sin(a) * Math.cos(b), Math.cos(a) * Math.sin(b), Math.sin(a) * Math.sin(b), Math.cos(a) * Math.cos(b)); // pitch about x, then yaw about y
}, [at, pitch, yaw] as const);
const aim = (p: Page, at: [number, number, number], quat: [number, number, number, number] = [0, 0, 0, 1]) => p.evaluate(([at, q]) => {
  const c = (window as unknown as { __xr: { controllers: { right: { position: { set(...a: number[]): void }; quaternion: { set(...a: number[]): void } } } } }).__xr.controllers.right;
  c.position.set(...at); c.quaternion.set(...q);
}, [at, quat] as const);
const trigger = async (p: Page, value: number) => { await p.evaluate((v) => (window as unknown as { __xr: { controllers: { right: { updateButtonValue(id: string, v: number): void } } } }).__xr.controllers.right.updateButtonValue("trigger", v), value); await later(p, 2); };
const select = async (p: Page) => { await trigger(p, 1); await trigger(p, 0); await later(p, 2); };
const connected = (p: Page, on: boolean) => p.evaluate((on) => { const c = (window as unknown as { __xr: { controllers: Record<string, { connected: boolean }> } }).__xr.controllers; c.left.connected = on; c.right.connected = on; }, on);
const session = (p: Page) => p.evaluate(() => { const x = (window as unknown as { __xrSession?: { __mode: string; enabledFeatures: string[] } }).__xrSession; return x ? { mode: x.__mode, features: x.enabledFeatures } : null; });

// ---- Scene3D reads
type Scene3 = { vis: boolean; pos: number[]; scale: number; yaw: number; q: number[]; lift: number; user: number; reticle: { vis: boolean; pos: number[] } | null };
const state = (p: Page) => p.evaluate(() => {
  const h = (window as unknown as { __s3: () => { root: { visible: boolean; position: { toArray(): number[] }; scale: { x: number }; rotation: { y: number }; quaternion: { toArray(): number[] } }; scene: { children: { geometry?: { type: string }; visible: boolean; matrix: { elements: number[] }; matrixAutoUpdate: boolean }[] }; pose(): { lift: number; scale: number } } }).__s3();
  const ring = h.scene.children.find((c) => c.geometry?.type === "RingGeometry" && c.matrixAutoUpdate === false);
  return { vis: h.root.visible, pos: h.root.position.toArray(), scale: h.root.scale.x, yaw: h.root.rotation.y, q: h.root.quaternion.toArray(), lift: h.pose().lift, user: h.pose().scale, reticle: ring ? { vis: ring.visible, pos: ring.matrix.elements.slice(12, 15) } : null } as Scene3;
});
const pokes = (p: Page) => p.getByText(/Poked \d+ times/).textContent();
const overlay = (p: Page) => p.locator("[data-xr-overlay]");
const pointer = (p: Page, type: string, id: number, x: number, y: number) => p.evaluate(([type, id, x, y]) => document.querySelector("[data-xr-overlay]")!.dispatchEvent(new PointerEvent(type as string, { pointerId: id as number, clientX: x as number, clientY: y as number, bubbles: true })), [type, id, x, y] as const);
// the emulator paints its room over the page and has no DOM overlay layer, so a real tap on an overlay button can't reach it: click it by script (same handler)
const tap = (p: Page, label: string) => p.evaluate((l) => (document.querySelector(`[data-xr-overlay] [aria-label="${l}"]`) as HTMLElement).click(), label);
const ends = (p: Page) => p.waitForFunction(() => !(window as unknown as { __xrSession?: unknown }).__xrSession);

// =========================================================== AR
// 1. Scene3D "View in your room" on an emulated Android Chrome phone (immersive-ar only, hit-test, anchors, dom-overlay)
await section("scene3d AR", async () => {
  const ctx = await device("phone", { userAgent: PIXEL_UA }), p = await openScene(ctx);
  const btn = p.getByRole("button", { name: "View in your room" });
  await btn.waitFor();
  expect("scene renders in WebGL, not the 3D-unavailable note", !(await p.getByText("3D isn't available here").count()));
  expect("AR: View in your room shows on web when the browser can do immersive-ar", true);
  expect("AR: no Enter VR on an ordinary phone", (await p.getByRole("button", { name: "Enter VR" }).count()) === 0);
  expect("AR: no 'works in the iPhone and Android apps' note where WebXR AR works", (await p.getByText(/View in your room needs a phone/).count()) === 0);
  await look(p, [0, 1.5, 0], 45); // standing, looking down 45 degrees at the floor
  await btn.click();
  await overlay(p).waitFor();
  await p.waitForFunction(() => (window as unknown as { __xrFrames: number }).__xrFrames > 3);
  const s = await session(p);
  expect("AR: starts an immersive-ar session", s?.mode === "immersive-ar");
  expect("AR: hit-test, anchors, local-floor granted", !!s && ["hit-test", "anchors", "local-floor"].every((f) => s.features.includes(f)), String(s?.features));
  await later(p, 6);
  let st = await state(p);
  expect("AR: frames render in the session", (await frames(p)) > 6);
  expect("AR: the model stays hidden until the person taps", !st.vis);
  expect("AR: a reticle follows the hit test (on the floor)", !!st.reticle?.vis && near(st.reticle.pos[1], 0, 0.15), JSON.stringify(st.reticle));
  await p.screenshot({ path: `${out}/ar-scene3d-1-reticle.png` });
  await aim(p, [0, 1, -0.5]);
  await tap(p, "Raise"); // a button is not a placement
  await tap(p, "Lower");
  await later(p, 2);
  expect("AR: tapping an overlay button doesn't place the model", !(await state(p)).vis);
  const hit = st.reticle!.pos;
  await select(p);
  await p.waitForFunction(() => (window as unknown as { __s3: () => { root: { visible: boolean } } }).__s3().root.visible);
  st = await state(p);
  expect("AR: placed at the hit pose", near(st.pos[0], hit[0], 0.05) && near(st.pos[1], hit[1], 0.05) && near(st.pos[2], hit[2], 0.05), `${st.pos} vs ${hit}`);
  expect("AR: real-world size (a 30 cm model is 30 cm: scale 1)", near(st.scale, 1, 0.001), String(st.scale));
  expect("AR: turned to face the person", near(Math.abs(st.yaw), 0, 0.1), String(st.yaw));
  await p.screenshot({ path: `${out}/ar-scene3d-2-placed.png` });
  // anchored: the person walks and turns, the model stays where it was in the room
  await look(p, [0.6, 1.5, 0.4], 45, 40);
  await later(p, 6);
  const moved = await state(p);
  expect("AR: stays anchored when the viewer moves", near(moved.pos[0], st.pos[0], 0.03) && near(moved.pos[2], st.pos[2], 0.03), `${moved.pos} vs ${st.pos}`);
  // adjust: resize, raise, turn by overlay buttons; pinch, twist and drag by touch
  const before = await state(p);
  await tap(p, "Raise");
  expect("AR: Raise lifts the model 5 cm", near((await state(p)).pos[1] - before.pos[1], 0.05, 0.005));
  await tap(p, "Lower");
  await tap(p, "Smaller");
  expect("AR: Smaller shrinks it by a fifth", near((await state(p)).user, 0.8, 0.001), String((await state(p)).user));
  await tap(p, "Turn left");
  expect("AR: Turn left turns it 15 degrees", near((await state(p)).yaw - before.yaw, Math.PI / 12, 0.01));
  const pre = (await state(p)).user;
  await pointer(p, "pointerdown", 1, 100, 400); await pointer(p, "pointerdown", 2, 200, 400);
  await pointer(p, "pointermove", 1, 100, 400); await pointer(p, "pointermove", 2, 300, 400); // the first move sets the start, the second doubles the distance
  const pinched = await state(p);
  expect("AR: pinch resizes (fingers twice as far apart: twice as big)", near(pinched.user, pre * 2, 0.05), `${pre} to ${pinched.user}`);
  await pointer(p, "pointerup", 1, 100, 400); await pointer(p, "pointerup", 2, 300, 400);
  await pointer(p, "pointerdown", 3, 200, 500); await pointer(p, "pointermove", 3, 200, 350);
  expect("AR: one-finger drag up raises it", near((await state(p)).lift, 0.1, 0.01), String((await state(p)).lift));
  await pointer(p, "pointerup", 3, 200, 350);
  await p.screenshot({ path: `${out}/ar-scene3d-3-adjusted.png` });
  // a tap on the placed model selects it: the node's action runs
  // re-place: Move goes back to the reticle
  await look(p, [0, 1.5, 0], 35);
  await tap(p, "Move it");
  await later(p, 4);
  const hunt = await state(p);
  expect("AR: Move hides it and brings the reticle back", !hunt.vis && !!hunt.reticle?.vis);
  const spot = hunt.reticle!.pos;
  await select(p);
  await p.waitForFunction(() => (window as unknown as { __s3: () => { root: { visible: boolean } } }).__s3().root.visible);
  const again = await state(p);
  expect("AR: placed again at the new hit pose", near(again.pos[0], spot[0], 0.05) && near(again.pos[2], spot[2], 0.05) && !near(again.pos[2], st.pos[2], 0.1), `${again.pos} vs ${spot}`);
  // select a node by tapping it: aim at the cube (0.1 m up, at the new place)
  const cube = [again.pos[0], again.pos[1] + 0.1 * again.scale, again.pos[2]] as [number, number, number];
  await aim(p, [cube[0], cube[1] + 0.3, cube[2]], [-Math.SQRT1_2, 0, 0, Math.SQRT1_2]);
  // a drag, a pinch or a twist is never a tap: after one, the controller's select must not reach the node
  await pointer(p, "pointerdown", 5, 200, 500); await pointer(p, "pointermove", 5, 200, 420); await pointer(p, "pointerup", 5, 200, 420);
  await select(p);
  expect("AR: a select right after a drag is not a tap", (await pokes(p)) === "Poked 0 times", String(await pokes(p)));
  await pointer(p, "pointerdown", 6, 100, 400); await pointer(p, "pointerdown", 7, 200, 400); await pointer(p, "pointerup", 6, 100, 400); await pointer(p, "pointerup", 7, 200, 400);
  await select(p);
  expect("AR: a select right after two fingers landed is not a tap", (await pokes(p)) === "Poked 0 times", String(await pokes(p)));
  await aim(p, [cube[0], (await state(p)).pos[1] + 0.1 * again.scale + 0.3, cube[2]], [-Math.SQRT1_2, 0, 0, Math.SQRT1_2]); // the drag above raised it
  await pointer(p, "pointerdown", 8, 200, 500); await pointer(p, "pointerup", 8, 200, 500);
  await select(p);
  await p.waitForFunction(() => /Poked 1 times/.test(document.body.textContent ?? ""), null, { timeout: 8000 }).catch(() => undefined);
  expect("AR: a clean tap on the placed model runs the node's action", (await pokes(p)) === "Poked 1 times", String(await pokes(p)));
  // Tilt: a toggle; while on, select is ignored; a one-finger drag tips it any way, a twist rolls it; Level removes the tilt and keeps the heading
  const tilt = p.getByRole("button", { name: "Tilt", exact: true }), headingOf = (q: number[]) => { const [x, y, z, w] = q; return Math.atan2(2 * (x * z + w * y), 1 - 2 * (x * x + y * y)); }, flat = (q: number[]) => near(q[0], 0, 0.01) && near(q[2], 0, 0.01);
  const flatBefore = flat((await state(p)).q);
  await tap(p, "Tilt");
  expect("AR: Tilt is a toggle (pressed while on)", (await tilt.getAttribute("aria-pressed")) === "true");
  await pointer(p, "pointerdown", 9, 200, 500); await pointer(p, "pointerup", 9, 200, 500);
  await select(p);
  expect("AR: while Tilt is on a select does nothing", (await pokes(p)) === "Poked 1 times");
  await pointer(p, "pointerdown", 10, 200, 400); await pointer(p, "pointermove", 10, 200, 520);
  const tipped = (await state(p)).q;
  expect("AR: in Tilt a vertical drag tips it about the camera's right axis (it is no longer flat)", flatBefore && !flat(tipped), JSON.stringify(tipped));
  await pointer(p, "pointermove", 10, 330, 520); await pointer(p, "pointerup", 10, 330, 520);
  expect("AR: in Tilt a horizontal drag turns it about up", !near(headingOf((await state(p)).q), headingOf(tipped), 0.05));
  const rolled0 = (await state(p)).q;
  await pointer(p, "pointerdown", 11, 100, 400); await pointer(p, "pointerdown", 12, 200, 400);
  await pointer(p, "pointermove", 11, 100, 400); await pointer(p, "pointermove", 12, 200, 460); // a twist (the first move sets the start)
  await pointer(p, "pointerup", 11, 100, 400); await pointer(p, "pointerup", 12, 200, 460);
  expect("AR: in Tilt a twist rolls it about the view axis", JSON.stringify((await state(p)).q) !== JSON.stringify(rolled0));
  await tap(p, "Level");
  const levelled = (await state(p)).q;
  expect("AR: Level removes the tilt (flat again)", flat(levelled), JSON.stringify(levelled));
  await tap(p, "Tilt");
  expect("AR: Tilt switches off again", (await tilt.getAttribute("aria-pressed")) === "false");
  await pointer(p, "pointerdown", 13, 100, 400); await pointer(p, "pointerdown", 14, 200, 400);
  await pointer(p, "pointermove", 13, 100, 400); await pointer(p, "pointermove", 14, 200, 460); await pointer(p, "pointerup", 13, 100, 400); await pointer(p, "pointerup", 14, 200, 460);
  expect("AR: with Tilt off a twist turns it about up (stays flat)", flat((await state(p)).q) && !near(headingOf((await state(p)).q), headingOf(levelled), 0.05));
  await p.screenshot({ path: `${out}/ar-scene3d-3b-tilt.png` });
  await tap(p, "Exit AR");
  await ends(p);
  await p.waitForFunction(() => (window as unknown as { __s3: () => { root: { scale: { x: number } } } }).__s3().root.scale.x === 1); // the scene's own end handler has run
  const done = await state(p);
  expect("AR: Done ends the session and puts the scene back", done.scale === 1 && done.pos[0] === 0 && done.pos[2] === 0 && !(await overlay(p).count()), JSON.stringify(done));
  await p.screenshot({ path: `${out}/ar-scene3d-4-after.png` });
  expect("AR: the button is still there after leaving", await btn.isVisible());
  await ctx.close();
});

// 2. Scene3D AR where the phone has no hit test: the model goes in front of the person, and says why
await section("scene3d AR without hit test", async () => {
  const ctx = await device("phone", { userAgent: PIXEL_UA, noHitTest: true }), p = await openScene(ctx);
  await look(p, [0, 1.5, 0], 30);
  await p.getByRole("button", { name: "View in your room" }).click();
  await overlay(p).waitFor();
  await p.waitForFunction(() => (window as unknown as { __s3: () => { root: { visible: boolean } } }).__s3().root.visible);
  const st = await state(p);
  expect("AR without hit test: placed 0.8 m ahead and 0.3 m below the eyes", near(st.pos[0], 0, 0.05) && near(st.pos[1], 1.2, 0.05) && near(st.pos[2], -0.8, 0.05), String(st.pos));
  expect("AR without hit test: says why", /can't find surfaces/.test((await overlay(p).textContent()) ?? ""));
  await ctx.close();
});

// 3. Chrome says AR works but the AR service (Google Play Services for AR) isn't installed: a plain message, and no dead button
await section("scene3d AR service missing", async () => {
  const ctx = await device("phone", { userAgent: PIXEL_UA, arFails: true }), p = await openScene(ctx);
  const btn = p.getByRole("button", { name: "View in your room" });
  await btn.click();
  await p.getByText(/AR needs Google Play Services for AR/).waitFor();
  expect("AR service missing: the message says what to install", true);
  expect("AR service missing: the button is gone for this page view", (await btn.count()) === 0);
  expect("AR service missing: the scene still works", (await p.getByText("Poked 0 times").count()) === 1 && (await overlay(p).count()) === 0);
  await ctx.close();
});

// 4. iPhone and iPad (no WebXR): AR Quick Look through a link with rel="ar" to the model's usdz
await section("iPhone Quick Look", async () => {
  // Chromium with an iPhone's user agent and no navigator.xr (Safari has none). Playwright's own WebKit build freezes on the web app's first load (the home page too), so the real engine can't be used here
  const ctx = await device(null, { userAgent: devices["iPhone 15"].userAgent });
  await ctx.addInitScript({ content: `Object.defineProperty(navigator, "xr", { value: undefined, configurable: true })` });
  const p = await openScene(ctx);
  const link = p.locator('a[rel="ar"]');
  await link.waitFor();
  const href = (await link.getAttribute("href")) ?? "";
  expect("Quick Look: a rel=ar link to the model's usdz", href === "https://models.xr.test/tetra.usdz", href);
  expect("Quick Look: it holds an image, which Safari needs to open the viewer", (await link.locator("img").count()) === 1);
  expect("Quick Look: no WebXR buttons (Safari has none) and no 'phone app' note", (await p.getByRole("button", { name: /Enter VR|View in your room/ }).count()) === 0 && (await p.getByText(/View in your room needs a phone/).count()) === 0);
  const file = Buffer.from(await p.evaluate(async (h) => Array.from(new Uint8Array(await (await fetch(h)).arrayBuffer())), href)); // what the link serves
  const problems = file.length ? usdzProblems(file) : ["could not fetch"];
  expect("Quick Look: the usdz is a zip whose first entry is a stored, 64-byte aligned .usda in metres with a material", problems.length === 0, problems.join("; "));
  await p.screenshot({ path: `${out}/quicklook-iphone.png` });
  await ctx.close();
});

// 5. Board AR on the same emulated phone: reticle, place on a table, move on it, anchor, re-place, leave
const boardCell = (p: Page, i: number) => p.evaluate((i) => {
  const { scene } = (window as unknown as { __bi: { scene: { board: { children: { isInstancedMesh?: boolean; count: number; getMatrixAt(i: number, m: unknown): void; instanceMatrix: { array: ArrayLike<number> } }[]; localToWorld(v: unknown): { toArray(): number[] }; position: { constructor: new (...a: number[]) => unknown } } } } }).__bi;
  const t = scene.board.children.find((c) => c.isInstancedMesh && c.count > 20)!, a = t.instanceMatrix.array;
  return scene.board.localToWorld(new scene.board.position.constructor(a[i * 16 + 12], a[i * 16 + 13] + 0.15, a[i * 16 + 14])).toArray();
}, i);
const boardInfo = (p: Page) => p.evaluate(() => {
  const { scene, app } = (window as unknown as { __bi: { scene: { scene: { children: { geometry?: { type: string }; matrixAutoUpdate: boolean; visible: boolean; matrix: { elements: number[] } }[] }; board: { visible: boolean; position: { toArray(): number[] }; scale: { x: number }; children: { isInstancedMesh?: boolean; count: number; instanceMatrix: { array: ArrayLike<number> } }[] } }; app: { sel: number; state: { moves: unknown[] } | null } } }).__bi;
  const ring = scene.scene.children.find((c) => c.geometry?.type === "RingGeometry" && c.matrixAutoUpdate === false), tiles = scene.board.children.find((c) => c.isInstancedMesh && c.count > 20)!;
  let r = 0;
  for (let i = 0; i < tiles.count; i++) r = Math.max(r, Math.hypot(tiles.instanceMatrix.array[i * 16 + 12], tiles.instanceMatrix.array[i * 16 + 14]));
  return { vis: scene.board.visible, pos: scene.board.position.toArray(), scale: scene.board.scale.x, width: 2 * r * scene.board.scale.x, ring: ring ? { vis: ring.visible, pos: ring.matrix.elements.slice(12, 15) } : null, sel: app.sel, moves: app.state?.moves.length ?? -1 };
});
const startBoard = async (p: Page) => { await p.locator("[data-a=pass]").click(); await p.locator("[data-a=go]").click(); await p.locator("#btn-confirm").waitFor({ state: "attached" }); };
await section("board AR", async () => {
  const ctx = await device("phone", { userAgent: PIXEL_UA }), p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(`[${now}] ${e.message} @ ${(e.stack ?? "").split("\n").slice(1, 5).map((l) => l.trim().replace(/^at /, "").slice(0, 70)).join(" < ")}`));
  await p.goto(boardUrl, { waitUntil: "domcontentloaded" });
  await startBoard(p);
  const ar = p.locator("#btn-ar");
  await ar.waitFor({ state: "visible" });
  expect("Board AR: the AR button shows, VR doesn't (a phone)", (await p.locator("#btn-vr").isHidden()) && (await ar.isVisible()));
  expect("Board AR: the button isn't covered by the coach line", await ar.click({ trial: true, timeout: 3000 }).then(() => true, () => false));
  await look(p, [0, 1.5, 0], 45);
  await ar.click();
  await p.waitForFunction(() => (window as unknown as { __xrFrames: number }).__xrFrames > 3);
  const s = await session(p);
  expect("Board AR: starts immersive-ar with hit-test and local-floor", s?.mode === "immersive-ar" && s.features.includes("hit-test") && s.features.includes("local-floor"), JSON.stringify(s));
  await p.waitForFunction(() => { const sc = (window as unknown as { __bi: { scene: { scene: { children: { geometry?: { type: string }; matrixAutoUpdate: boolean; visible: boolean }[] } } } }).__bi.scene.scene; return sc.children.some((c) => c.geometry?.type === "RingGeometry" && c.matrixAutoUpdate === false && c.visible); });
  let b = await boardInfo(p);
  expect("Board AR: the reticle shows and the board waits (hidden)", !b.vis && !!b.ring?.vis);
  await p.screenshot({ path: `${out}/ar-board-1-reticle.png` });
  const spot = b.ring!.pos;
  await select(p);
  await p.waitForFunction(() => (window as unknown as { __bi: { scene: { board: { visible: boolean } } } }).__bi.scene.board.visible);
  b = await boardInfo(p);
  expect("Board AR: placed at the hit pose", near(b.pos[0], spot[0], 0.05) && near(b.pos[2], spot[2], 0.05) && near(b.pos[1], spot[1], 0.05), `${b.pos} vs ${spot}`);
  expect("Board AR: a table-sized board (20 to 80 cm across)", b.width > 0.2 && b.width < 0.8, `${(b.width * 100).toFixed(0)} cm`);
  await p.screenshot({ path: `${out}/ar-board-2-placed.png` });
  await look(p, [0.5, 1.5, 0.5], 45, 30);
  await later(p, 6);
  const after = await boardInfo(p);
  expect("Board AR: the board stays put when the viewer moves", near(after.pos[0], b.pos[0], 0.02) && near(after.pos[2], b.pos[2], 0.02));
  // a move: aim at tile 18 (the middle), select with the controller, confirm with the page's button (the DOM overlay)
  const target = await boardCell(p, 18);
  await aim(p, [target[0], target[1] + 0.3, target[2]], [-Math.SQRT1_2, 0, 0, Math.SQRT1_2]);
  await select(p);
  await p.waitForFunction(() => (window as unknown as { __bi: { app: { sel: number } } }).__bi.app.sel >= 0);
  expect("Board AR: a controller ray selects a tile", (await boardInfo(p)).sel === 18, String((await boardInfo(p)).sel));
  await p.evaluate(() => document.getElementById("btn-confirm")!.click());
  await p.waitForFunction(() => (window as unknown as { __bi: { app: { state: { moves: unknown[] } } } }).__bi.app.state.moves.length === 1);
  expect("Board AR: the move is made and recorded", (await boardInfo(p)).moves === 1);
  await p.screenshot({ path: `${out}/ar-board-3-move.png` });
  // re-place: a tap off the board, at a new hit
  await look(p, [0, 1.5, 0], 30);
  await later(p, 6);
  const next = (await boardInfo(p)).ring;
  expect("Board AR: the reticle is back after placing, for re-placing", !!next?.vis);
  await aim(p, [1.5, 1, 1.5]); // away from the board
  await select(p);
  await p.waitForFunction((was) => { const bd = (window as unknown as { __bi: { scene: { board: { position: { z: number } } } } }).__bi.scene.board.position; return Math.abs(bd.z - (was as number)) > 0.05; }, b.pos[2]);
  const re = await boardInfo(p);
  expect("Board AR: re-placed at the new hit pose", near(re.pos[2], next!.pos[2], 0.05) && near(re.pos[0], next!.pos[0], 0.05), `${re.pos} vs ${next!.pos}`);
  expect("Board AR: the game kept its move", re.moves === 1);
  await p.evaluate(() => document.getElementById("btn-ar")!.click()); // Exit AR (a script click: the emulator paints over the page)
  await ends(p);
  await p.waitForFunction(() => (window as unknown as { __bi: { scene: { board: { visible: boolean } } } }).__bi.scene.board.visible);
  const fin = await boardInfo(p);
  expect("Board AR: leaving restores the page (board back, button says Place again)", fin.vis && near(fin.scale, 1, 0.001) && /Place on table/.test((await ar.textContent()) ?? ""), JSON.stringify(fin));
  await ctx.close();
});

// =========================================================== VR
await section("scene3d VR", async () => {
  // on an ordinary phone Chrome says VR is supported, but there is no headset: no button
  const phone = await device("quest", { userAgent: PIXEL_UA }), pp = await openScene(phone);
  await pp.getByText("Cardboard").waitFor();
    expect("VR: no Enter VR on a phone that claims VR support", (await pp.getByRole("button", { name: "Enter VR" }).count()) === 0);
  await phone.close();
  const ctx = await device("quest", { userAgent: QUEST_UA, viewport: { width: 800, height: 700 } }), p = await openScene(ctx);
  const btn = p.getByRole("button", { name: "Enter VR" });
  await btn.waitFor();
  expect("VR: Enter VR shows in a headset browser", true);
  await aim(p, [0, 0.85, -0.2]); // the right controller, in front of the table, pointing straight ahead
  await btn.click();
  await p.waitForFunction(() => (window as unknown as { __xrFrames: number }).__xrFrames > 3);
  const s = await session(p);
  expect("VR: starts an immersive-vr session on local-floor", s?.mode === "immersive-vr" && s.features.includes("local-floor"), JSON.stringify(s));
  await later(p, 5);
  expect("VR: frames render in the session", (await frames(p)) > 6);
  const st = await state(p);
  expect("VR: the scene sits on a table in front of the person (y 0.75, z -0.8)", near(st.pos[1], 0.75, 0.01) && near(st.pos[2], -0.8, 0.01), String(st.pos));
  await p.screenshot({ path: `${out}/vr-scene3d-1-table.png` });
  await aim(p, [0, 0.85, -0.2]); // at the cube (0.1 m up on the table)
  await select(p);
  await p.waitForFunction(() => /Poked 1 times/.test(document.body.textContent ?? ""), null, { timeout: 8000 }).catch(() => undefined);
  expect("VR: a controller select on the cube runs its action", (await pokes(p)) === "Poked 1 times", String(await pokes(p)));
  await p.screenshot({ path: `${out}/vr-scene3d-2-select.png` });
  await p.evaluate(() => (window as unknown as { __xrSession: { end(): void } }).__xrSession.end());
  await ends(p);
  const back = await state(p);
  expect("VR: exiting puts the scene back where it was", back.scale === 1 && back.pos[0] === 0 && back.pos[1] === 0 && back.pos[2] === 0, String(back.pos));
  expect("VR: the page works after exit (button, scene)", (await btn.isVisible()) && (await pokes(p)) === "Poked 1 times");
  // no controllers: gaze. The dot aims; a viewer's button or a screen tap selects (the emulator has no gaze input source, so only the dot is checked)
  await connected(p, false);
  await btn.click();
  await p.waitForFunction(() => (window as unknown as { __xrFrames: number }).__xrFrames > 0);
  await later(p, 4);
  await p.screenshot({ path: `${out}/vr-scene3d-3-gaze.png` });
  await p.evaluate(() => (window as unknown as { __xrSession: { end(): void } }).__xrSession.end());
  await ends(p);
  await ctx.close();
});

await section("board VR", async () => {
  const ctx = await device("quest", { userAgent: QUEST_UA, viewport: { width: 800, height: 700 } }), p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(`[${now}] ${e.message} @ ${(e.stack ?? "").split("\n").slice(1, 5).map((l) => l.trim().replace(/^at /, "").slice(0, 70)).join(" < ")}`));
  await p.goto(boardUrl, { waitUntil: "domcontentloaded" });
  await startBoard(p);
  const vr = p.locator("#btn-vr");
  await vr.waitFor({ state: "visible" });
  await vr.click();
  await p.waitForFunction(() => (window as unknown as { __xrFrames: number }).__xrFrames > 3);
  const s = await session(p);
  expect("Board VR: starts an immersive-vr session", s?.mode === "immersive-vr", JSON.stringify(s));
  await later(p, 4);
  const b = await boardInfo(p);
  expect("Board VR: the board is table sized, in front of the person (about 1.2 m wide at most)", b.vis && b.width > 0.3 && b.width < 1.2 && near(b.pos[1], 0.92, 0.05) && b.pos[2] < -0.3, `${(b.width * 100).toFixed(0)} cm at ${b.pos}`);
  await p.screenshot({ path: `${out}/vr-board-1-table.png` });
  const target = await boardCell(p, 18);
  await aim(p, [target[0], target[1] + 0.3, target[2]], [-Math.SQRT1_2, 0, 0, Math.SQRT1_2]);
  await select(p);
  await p.waitForFunction(() => (window as unknown as { __bi: { app: { sel: number } } }).__bi.app.sel >= 0);
  expect("Board VR: a controller ray selects a hex", (await boardInfo(p)).sel === 18, String((await boardInfo(p)).sel));
  // the VR panel is a canvas on a plane: it must be up, and redraw (the score and turn) after a move
  const panel = () => p.evaluate(() => {
    const sc = (window as unknown as { __bi: { scene: { scene: { children: { geometry?: { type: string; parameters?: { width: number } }; visible: boolean; material?: { map?: { image: HTMLCanvasElement } } }[] } } } }).__bi.scene.scene;
    const m = sc.children.find((c) => c.geometry?.type === "PlaneGeometry" && c.geometry.parameters?.width === 0.5);
    return m ? { vis: m.visible, picture: m.material!.map!.image.toDataURL() } : null;
  });
  const panel0 = await panel();
  expect("Board VR: the VR panel is up", !!panel0?.vis);
  await p.screenshot({ path: `${out}/vr-board-2-panel.png` });
  await p.evaluate(() => document.getElementById("btn-confirm")!.click()); // the panel's own button is hit by ray in a headset; the page's is the fallback this script can reach
  await p.waitForFunction(() => (window as unknown as { __bi: { app: { state: { moves: unknown[] } } } }).__bi.app.state.moves.length === 1);
  expect("Board VR: a move is made and recorded", (await boardInfo(p)).moves === 1);
  await later(p, 4);
  expect("Board VR: the panel redraws with the new score and turn", (await panel())?.picture !== panel0?.picture);
  await p.evaluate(() => (window as unknown as { __xrSession: { end(): void } }).__xrSession.end());
  await ends(p);
  const fin = await boardInfo(p);
  expect("Board VR: exit puts the board back", fin.vis && near(fin.scale, 1, 0.001));
  await ctx.close();
});

// =========================================================== no WebXR at all
await section("no emulator", async () => {
  const ctx = await device(null, { viewport: { width: 800, height: 700 } }), p = await openScene(ctx);
  await p.getByText("Cardboard").waitFor();
  const xr = await p.evaluate(async () => { const x = (navigator as unknown as { xr?: { isSessionSupported(m: string): Promise<boolean> } }).xr; return x ? [await x.isSessionSupported("immersive-vr"), await x.isSessionSupported("immersive-ar")] : null; });
  expect("no WebXR: the browser really has none here", !xr || (!xr[0] && !xr[1]), JSON.stringify(xr));
  expect("no WebXR: Scene3D has no Enter VR and no View in your room button", (await p.getByRole("button", { name: /Enter VR|View in your room/ }).count()) === 0);
  expect("no WebXR: Scene3D says View in your room needs the phone app, and Cardboard stays", (await p.getByText(/View in your room needs a phone/).count()) === 1);
  expect("no WebXR: the scene renders and a tap works", (await p.locator("canvas").count()) === 1 && (await p.getByText("Poked 0 times").count()) === 1);
  await p.screenshot({ path: `${out}/no-xr-scene3d.png` });
  const bp = await ctx.newPage();
  bp.on("pageerror", (e) => errors.push(`[${now}] ${e.message} @ ${(e.stack ?? "").split("\n").slice(1, 5).map((l) => l.trim().replace(/^at /, "").slice(0, 70)).join(" < ")}`));
  await bp.goto(boardUrl, { waitUntil: "domcontentloaded" });
  await startBoard(bp);
  expect("no WebXR: Board's VR and AR buttons are hidden", (await bp.locator("#btn-vr").isHidden()) && (await bp.locator("#btn-ar").isHidden()));
  const [x, y] = await bp.evaluate(() => (window as unknown as { __bi: { scene: { screenOf(i: number): number[] } } }).__bi.scene.screenOf(18));
  await bp.mouse.click(x, y);
  await bp.waitForFunction(() => (window as unknown as { __bi: { app: { sel: number } } }).__bi.app.sel === 18);
  await bp.locator("#btn-confirm").click();
  await bp.waitForFunction(() => (window as unknown as { __bi: { app: { state: { moves: unknown[] } } } }).__bi.app.state.moves.length === 1);
  expect("no WebXR: Board plays normally (select a tile, confirm, the move is recorded)", true);
  await bp.screenshot({ path: `${out}/no-xr-board.png` });
  await ctx.close();
});

await browser.close();
board.close();
if (errors.length) bad.push(`page errors: ${[...new Set(errors)].slice(0, 3).join(" | ")}`);
console.log(`ok (${ok.length}):\n  ${ok.join("\n  ")}`);
console.log(`times: ${times.join(", ")}`);
if (bad.length) {
  console.log(`FAILED (${bad.length}):\n  ${bad.join("\n  ")}`);
  process.exit(1);
}
