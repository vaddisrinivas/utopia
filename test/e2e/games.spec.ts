// Web games in real browsers (ADR 0026, 0028). Needs the built app with the games catalog (a throwaway key, never a real one); the config serves the build and a relay:
//   UTOPIA_KEY=/tmp/throwaway.key npx tsx scripts/publish.mts --kind games public/catalog-games && npm run build:web
//   npx playwright test --project=games:chromium   (also games:webkit and games:firefox; --grep picks steps)
// Every browser context is a separate person (own storage, own save, own sync). Steps await conditions, never fixed sleeps.
// A step an engine can't run (no WebGL in this headless build, say) is skipped with its reason, never silently.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Browser, BrowserContext, ElementHandle, Frame, Page } from "@playwright/test";
import { relay, test, url } from "./fixtures";

test.describe.configure({ timeout: 600_000 });
const line = (e: unknown) => { const m = String((e as Error)?.message ?? e).split("\n"); return [m[0], m.find((l) => /waiting for|locator\(/.test(l))?.trim()].filter(Boolean).join(" ").slice(0, 300); };
const must = (cond: unknown, what: string) => { if (!cond) throw new Error(what); };

// ---- what the build published
// "Reviewed" is only for the publisher this build pins (packages/runtime/toolcatalog.json); a throwaway-signed catalog is "Not reviewed" (both sides: test/game-reviewed.test.ts).
const pinned = (JSON.parse(readFileSync("packages/runtime/toolcatalog.json", "utf8")) as { key: string }).key;
let index: { signature: { key: string }; apps: { name: string; utopia: { id: string }; url: string }[] } | undefined, browser: Browser, webgl = false;
const listed = (name: string) => index!.apps.find((a) => a.name === name)!;
// the demo's entry with a large file made here, so that a pasted game's big download is fetched and hash-checked too
const big = Buffer.alloc(750_000, "large game file ");
const demoJson = JSON.parse(readFileSync("games/demo/entry.json", "utf8"));
demoJson.files.push({ path: "big.js", sha256: createHash("sha256").update(big).digest("hex"), bytes: big.length });
const demoEntry = JSON.stringify(demoJson);
const demoFiles = (p: string) => (p === "big.js" ? big : readFileSync(`games/demo/files/${p}`));
const board = JSON.parse(readFileSync("games/board/games/beacon-isles.board.json", "utf8")) as Record<string, unknown>;
test.beforeAll(async ({ browser: b }) => {
  browser = b;
  index = await fetch(`${url}/catalog-games/index.json`).then((r) => r.json()).catch(() => undefined); // the SPA answers a missing file with its index page: not JSON
  test.skip(!index, "this build has no games catalog (see the commands at the top of this file)");
  const probe = await person(browser, "probe");
  await probe.page.goto(`${url}/`, { waitUntil: "domcontentloaded" });
  webgl = await probe.page.evaluate(() => { try { const c = document.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); } catch { return false; } });
  await probe.ctx.close();
});

// ---- people
async function person(browser: Browser, label: string, size = { width: 1440, height: 900 }, extra: (c: BrowserContext) => Promise<void> = async () => undefined) {
  const ctx = await browser.newContext({ viewport: size, colorScheme: "dark", serviceWorkers: "block", acceptDownloads: false });
  await ctx.addInitScript({ content: `try { localStorage.setItem("utopia:intro", "1") } catch {}` }); // the intro is covered elsewhere; frames have no storage, hence the try
  await extra(ctx);
  const page = await ctx.newPage();
  page.setDefaultTimeout(90000); // a busy machine renders slowly; a real hang still ends the step
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`${label}: ${e.message}`));
  return { ctx, page, label, errors, size };
}
const body = (p: Page) => p.textContent("body").then((t) => t ?? "");

/** Settings → sync: a relay and this person's own code, so rooms and shared scores have somewhere to go. */
async function sync(p: Page, code: string) {
  await p.goto(`${url}/settings/storage`, { waitUntil: "networkidle" });
  await p.getByText("All your devices", { exact: true }).click();
  await p.getByLabel("More", { exact: true }).click();
  await p.getByLabel("Relay URL").fill(relay);
  await p.getByLabel("Sync code").fill(code);
  await p.getByRole("button", { name: "Sync now" }).click();
  await p.getByText(/✓ Synced|✗/).waitFor({ timeout: 20000 });
  must((await body(p)).includes("✓ Synced"), "sync to the relay failed (is the relay running?)");
}

/** Discover → Games → the game's card. Leaves the page on its permission screen. */
async function openFromDiscover(p: Page, name: string) {
  await p.goto(`${url}/discover?cat=Games`, { waitUntil: "networkidle" });
  await p.getByText(name, { exact: true }).first().click();
  await p.waitForURL(/\/game\//);
  await p.getByText("It would like to").waitFor();
}
/** Polls an async expression inside the page (or frame) until it is truthy: waitForFunction doesn't wait on a promise. */
const until = (where: Page | Frame, expr: string, ms = 40000) => where.evaluate(`(async () => { const t0 = Date.now(); for (;;) { const v = await (${expr}); if (v) return v; if (Date.now() - t0 > ${ms}) throw new Error("timed out waiting for: " + ${JSON.stringify(expr.slice(0, 90))}); await new Promise((r) => setTimeout(r, 100)); } })()`);
/** Waits until a stored value has reached IndexedDB (the web store writes there a moment after memory), so a reload can't beat it. */
const persisted = (p: Page, key: string, text: string) => until(p, `(async () => {
  for (const { name } of await indexedDB.databases()) {
    const db = await new Promise((ok) => { const q = indexedDB.open(name); q.onsuccess = () => ok(q.result); });
    for (const s of Array.from(db.objectStoreNames)) {
      const v = await new Promise((ok) => { const q = db.transaction(s).objectStore(s).get(${JSON.stringify(key)}); q.onsuccess = () => ok(q.result); q.onerror = () => ok(undefined); });
      if (typeof v === "string" && v.includes(${JSON.stringify(text)})) { db.close(); return true; }
    }
    db.close();
  }
  return false;
})()`, 20000);
/** The game itself: the shell's own frame (public/game-frame.html). */
const inShell = async (h: ElementHandle) => (await (await (await h.contentFrame())!.waitForSelector("iframe", { timeout: 60000 })).contentFrame())!;
/** The running game's frame, once the shim is in it. */
async function frameOf(p: Page): Promise<Frame> {
  const h = await p.locator('iframe[title="Game"]').elementHandle({ timeout: 90000 }).catch(async (e) => { throw new Error(`no game frame (${line(e)}); frames on the page: ${await p.locator("iframe").count()}; at ${p.url().slice(0, 90)}; it shows: ${(await p.getByRole("button").allTextContents()).filter(Boolean).slice(-3).join(" | ")} ${((await body(p)).replace(/\s+/g, " ").match(/(Couldn't|doesn't|Nothing was added|isn't)[^.]*\./)?.[0] ?? "")}`); });
  must(h, "no game frame on the page");
  const f = await inShell(h!);
  await f.waitForFunction(() => !!(window as unknown as { utopia?: { save?: unknown } }).utopia?.save && document.readyState !== "loading");
  return f;
}
/** "Add and play" (or "Play" when it is already here), then the frame. */
async function play(p: Page) {
  await p.getByRole("button", { name: /^(Add and play|Play)$/ }).click({ timeout: 60000 }).catch(async (e) => { throw new Error(`${line(e)}; at ${p.url().slice(0, 80)} buttons: ${(await p.getByRole("button").allTextContents()).filter(Boolean).slice(-4).join(" | ")}; text: ${(await body(p)).replace(/\s+/g, " ").slice(-200)}`); });
  return frameOf(p);
}
const install = async (p: Page, name: string) => { await openFromDiscover(p, name); return play(p); };
// ---- every game draws (a sealed frame that was handed nothing stays white, which "the frame exists" can't tell)
const { PNG } = createRequire(`${process.cwd()}/`)("pngjs") as { PNG: { sync: { read(b: Buffer): { data: Uint8Array } } } };
/** Distinct colours in a screenshot of the game's frame (a blank or one-colour page has one or two). */
async function colours(p: Page): Promise<number> {
  const { data } = PNG.sync.read(await p.locator('iframe[title="Game"]').screenshot());
  const seen = new Set<number>();
  for (let i = 0; i < data.length && seen.size < 64; i += 4 * 7) seen.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
  return seen.size;
}
const drawn = async (p: Page, what: string) => {
  const t0 = Date.now();
  let n = 0;
  while ((n = await colours(p)) < 8) { must(Date.now() - t0 < 30000, `${what}: the frame stayed blank (${n} colours); it shows: ${(await body(p)).replace(/\s+/g, " ").slice(-120)}`); await p.waitForTimeout(300); }
};
// ---- the board, from outside the frame
const bi = <T,>(f: Frame, expr: string) => f.evaluate<T>(`(() => { const B = window.__bi, a = B.app; return (${expr}); })()`);
/** Click a tile the way a player does (on the canvas), then press Confirm. `cell` defaults to the engine's own best pick. */
async function move(p: Page, f: Frame, cell?: number) {
  const c = cell ?? (await bi<number>(f, "B.suggest()"));
  const [x, y] = await bi<[number, number]>(f, `B.scene.screenOf(${c})`);
  const box = (await p.locator('iframe[title="Game"]').boundingBox())!;
  const before = await bi<number>(f, "a.state ? a.state.turn : -1");
  await p.mouse.click(box.x + x, box.y + y);
  await f.waitForFunction(`window.__bi.app.sel === ${c}`);
  await f.locator("#btn-confirm").click({ force: true }); // the button pulses, so it is never "stable"
  return { cell: c, before };
}
const tap = (f: Frame, sel: string) => f.locator(sel).click({ timeout: 15000 }).catch(async (e) => { throw new Error(`${line(e)}; the screen shows: ${((await f.evaluate(`document.querySelector("#screen")?.innerText ?? ""`)) as string).replace(/\s+/g, " ").slice(0, 160)}`); });
const menuTap = (f: Frame, a: string) => tap(f, `#screen [data-a="${a}"]`);

// ---- the steps
const step = (name: string, run: () => Promise<void>, needs?: "webgl") => test(name, async () => {
  test.skip(needs === "webgl" && !webgl, "this headless build has no WebGL, and the game draws with it");
  await run();
});

// ===== catalog and install
step("catalog: Discover lists Orb Dash and Board under Games", async () => {
  const u = await person(browser, "catalog");
  await u.page.goto(`${url}/discover?cat=Games`, { waitUntil: "networkidle" });
  for (const g of ["Orb Dash", "Board"]) await u.page.getByText(g, { exact: true }).first().waitFor();
  await u.ctx.close();
  const m = await person(browser, "catalog-375", { width: 375, height: 812 });
  await m.page.goto(`${url}/discover?cat=Games`, { waitUntil: "networkidle" });
  await m.page.getByText("Board", { exact: true }).first().waitFor();
  await m.ctx.close();
});
step("install: permission screen, then Add and play (Orb Dash)", async () => {
  for (const size of [{ width: 1440, height: 900 }, { width: 375, height: 812 }]) {
    const u = await person(browser, `perm-${size.width}`, size);
    await openFromDiscover(u.page, "Orb Dash");
    const t = await body(u.page);
    const ours = index!.signature.key === pinned;
    must(ours ? /Reviewed/.test(t) && !/Not reviewed/.test(t) : /Not reviewed/.test(t), `a catalog game signed ${ours ? "by" : "by another than"} this build's publisher should say ${ours ? "Reviewed" : "Not reviewed"}`);
    must(/Stay offline: no network at all/.test(t) && /Nothing else: no apps, data, files, camera, microphone or accounts/.test(t), "the permission lines are missing");
    const f = await play(u.page);
    must(await f.evaluate(() => document.title.length > 0 || !!document.body), "the game didn't load");
    await u.ctx.close();
  }
});

// ===== every game draws
step("render: every game in the catalog draws pixels, and a reloaded frame draws again", async () => {
  must(index!.apps.length >= 6, `the catalog lists ${index!.apps.length} games`);
  for (const g of index!.apps) {
    const u = await person(browser, `draw-${g.name}`);
    await openFromDiscover(u.page, g.name);
    await u.page.getByRole("button", { name: /^(Add and play|Play)$/ }).click();
    const h = await u.page.locator('iframe[title="Game"]').elementHandle();
    const f = await inShell(h!);
    await f.waitForFunction(() => document.readyState !== "loading" && document.body.children.length > 0, undefined, { timeout: 60000 });
    await drawn(u.page, g.name);
    if (g.name === "Board") { // the board's own canvas, not just the page behind it
      must(await f.evaluate(() => [...document.querySelectorAll("canvas")].some((c) => c.width > 0 && c.height > 0)), "Board has no canvas with a size");
      await u.page.evaluate(() => { const i = document.querySelector("iframe")!; i.src = i.src; }); // the frame reloads (a shell with nothing in it): it must ask for its game again
      await u.page.waitForTimeout(500);
      await drawn(u.page, "Board after the frame reloaded");
    }
    must(u.errors.length === 0, `${g.name}: ${u.errors.join("; ")}`);
    await u.ctx.close();
  }
});

// ===== the sandbox, from inside Orb Dash's frame
step("sandbox: exactly allow-scripts; no storage, cookies or parent; undeclared host blocked", async () => {
  const u = await person(browser, "sandbox");
  const hit: string[] = [];
  await u.ctx.route(/example\.(com|org)/, (r) => { hit.push(r.request().url()); return r.fulfill({ status: 200, body: "x" }); }); // reached only if the browser let a request out
  await install(u.page, "Orb Dash");
  must((await u.page.locator('iframe[title="Game"]').getAttribute("sandbox")) === "allow-scripts", `sandbox attribute is "${await u.page.locator('iframe[title="Game"]').getAttribute("sandbox")}"`);
  const f = await frameOf(u.page);
  const r = await f.evaluate(`(async () => {
    const t = (g) => { try { g(); return "ALLOWED"; } catch (e) { return e.name; } };
    const fetched = await fetch("https://example.com/x.json").then(() => "ALLOWED", (e) => e.name);
    const img = await new Promise((ok) => { const i = new Image(); i.onload = () => ok("ALLOWED"); i.onerror = () => ok("blocked"); i.src = "https://example.org/x.png"; });
    return { ls: t(() => localStorage.length), ss: t(() => sessionStorage.length), cookie: t(() => document.cookie), parentDoc: t(() => parent.document.title), parentLs: t(() => parent.localStorage.length), top: t(() => top.location.href), fetched, img, origin: self.origin };
  })()`) as Record<string, string>;
  for (const k of ["ls", "ss", "cookie", "parentDoc", "parentLs", "top"]) must(r[k] !== "ALLOWED", `${k} was allowed inside the sealed frame`);
  must(r.fetched !== "ALLOWED" && r.img === "blocked", `an undeclared host was reachable (fetch ${r.fetched}, image ${r.img})`);
  must(!hit.length, `a request left for an undeclared host: ${hit[0]}`);
  must(r.origin === "null", `the frame's origin is ${r.origin}, not opaque`);
  await u.ctx.close();
});
step("sandbox: an oversize save is refused; rate limiting says Too many messages", async () => {
  const u = await person(browser, "limits");
  await install(u.page, "Orb Dash");
  const f = await frameOf(u.page);
  const big = await f.evaluate(`window.utopia.save("x".repeat(1049000)).then(() => "SAVED", (e) => e.message)`);
  must(/over 1 MB|too big/.test(String(big)), `an oversize save answered "${big}"`);
  const huge = await f.evaluate(`window.utopia.save("x".repeat(1200000)).then(() => "SAVED", (e) => e.message)`);
  must(/too big/.test(String(huge)), `a huge message answered "${huge}"`);
  const flood = (await f.evaluate(`Promise.all(Array.from({ length: 150 }, () => window.utopia.scores().then(() => "ok", (e) => e.message)))`)) as string[];
  must(flood.some((m) => /Too many messages/.test(m)), `150 quick calls were all answered: ${[...new Set(flood)].join(" | ")}`);
  await u.ctx.close();
});
step("sandbox: a tampered file refuses to run (on this device, and when adding)", async () => {
  const u = await person(browser, "tamper");
  const id = listed("Orb Dash").utopia.id;
  await install(u.page, "Orb Dash");
  await u.page.goto(`${url}/discover`, { waitUntil: "networkidle" });
  const changed = await u.page.evaluate((k) => { // a byte changed on disk since the game was added
    const rec = JSON.parse(localStorage.getItem(k)!);
    rec.files["game.js"] = btoa("alert(1)");
    localStorage.setItem(k, JSON.stringify(rec));
    return true;
  }, `utopia:gamefiles:${id}`);
  must(changed, "no stored game to tamper with");
  await u.page.goto(`${url}/game/${id}`, { waitUntil: "networkidle" });
  await u.page.getByRole("button", { name: "Play" }).click();
  await u.page.getByText(/doesn't match|hash/i).first().waitFor({ timeout: 10000 }).catch(() => undefined);
  const t = await body(u.page);
  must(/hash doesn't match|doesn't match/.test(t), `the tampered game gave no plain refusal: "${t.replace(/\s+/g, " ").slice(-200)}"`);
  must((await u.page.locator('iframe[title="Game"]').count()) === 0, "a tampered game still got a frame");
  await u.ctx.close();
});

// ===== save / load and scores
step("save/load: a save survives a reload", async () => {
  const u = await person(browser, "save");
  await install(u.page, "Orb Dash");
  const f = await frameOf(u.page);
  await f.evaluate(`window.utopia.save({ best: 41, note: "kept" })`);
  const id = listed("Orb Dash").utopia.id;
  for (const [k, t] of [[`utopia:data:wg-${id}`, "kept"], [`utopia:pkg:wg-${id}`, "Game saves"]]) await persisted(u.page, k, t); // the bridge writes a moment later, then the store
  await u.page.reload({ waitUntil: "networkidle" });
  const f2 = await play(u.page);
  const got = await f2.evaluate(`window.utopia.load()`);
  must(JSON.stringify(got) === JSON.stringify({ best: 41, note: "kept" }), `load after reload gave ${JSON.stringify(got)}; stored: ${await u.page.evaluate((k) => localStorage.getItem(k), `utopia:data:wg-${id}`)}`);
  await u.ctx.close();
});
step("scores: playing a round posts a score", async () => {
  const u = await person(browser, "score");
  const f = await install(u.page, "Orb Dash");
  const middle = await f.evaluate(() => new Promise<number[]>((done) => requestAnimationFrame(() => { // after the game's own frame, before the buffer is shown
    const gl = (document.getElementById("c") as HTMLCanvasElement).getContext("webgl")!, px = new Uint8Array(4);
    gl.readPixels(gl.drawingBufferWidth >> 1, gl.drawingBufferHeight >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    done([...px]);
  })));
  must(middle[0] > 200 && middle[1] > 180 && middle[2] < 120, `the orb isn't drawn in the middle: ${middle}`);
  await f.locator("#start").click();
  const box = (await u.page.locator('iframe[title="Game"]').boundingBox())!;
  for (let i = 0; i < 8; i++) await u.page.mouse.move(box.x + 100 + i * 90, box.y + 250 + (i % 2) * 120); // steer
  await f.waitForFunction(() => /Scores: /.test(document.getElementById("log")!.textContent ?? ""), undefined, { timeout: 30000 }); // a round lasts ten seconds
  const top = (await f.evaluate(`window.utopia.scores()`)) as { value: number; me: boolean }[];
  must(top.length === 1 && top[0].me, `the score list is ${JSON.stringify(top)}`);
  await u.ctx.close();
}, "webgl");
step("scores: two people in a shared score list see each other's", async () => {
  const a = await person(browser, "scores-A"), b = await person(browser, "scores-B");
  await sync(a.page, `ga-${Date.now().toString(36)}`);
  await sync(b.page, `gb-${Date.now().toString(36)}`);
  const fa = await install(a.page, "Orb Dash"), fb = await install(b.page, "Orb Dash");
  const invite = (await fa.evaluate(`window.utopia.link()`)) as string;
  must(invite.length > 20, "no invite for the score list");
  await fb.evaluate(`window.utopia.join(${JSON.stringify(invite)})`);
  await fa.evaluate(`window.utopia.score(30)`);
  await fb.evaluate(`window.utopia.score(50)`);
  await Promise.all([["A", fa], ["B", fb]].map(([who, f]) => until(f as Frame, `window.utopia.scores().then((r) => [30, 50].every((v) => r.some((x) => x.value === v)))`, 60000).catch(() => { throw new Error(`${who} never saw both scores`); }))); // both ask at once: the host lets B in when it looks, B adds its rows once let in
  const la = (await fa.evaluate(`window.utopia.scores()`)) as { value: number; me: boolean }[];
  must(la.find((r) => r.value === 30)?.me === true && la.find((r) => r.value === 50)?.me === false, `me flags are wrong in A's list: ${JSON.stringify(la)}`);
  await a.ctx.close(); await b.ctx.close();
});

// ===== add a game by pasting its entry
const rawOf = (u: string) => decodeURIComponent(u.replace(/^.*\/7f625d121bb7acd24c393c6529d42e08344df55c\//, ""));
async function pasteEntry(p: Page, text: string) {
  await p.goto(`${url}/discover`, { waitUntil: "networkidle" });
  await p.getByRole("button", { name: "Paste link" }).first().click();
  await p.getByLabel("Link to an app").fill(text);
  await p.getByRole("button", { name: "Install", exact: true }).click();
  await p.waitForURL(/\/game\//);
}
const fromLocal = (hostile: string | null) => async (c: BrowserContext) => { // the game's source, served from here: nothing goes to GitHub
  await c.route(/raw\.githubusercontent\.com/, (r) => {
    const path = rawOf(r.request().url());
    try {
      const bytes = hostile === path ? Buffer.from("alert(1)") : demoFiles(path);
      return r.fulfill({ status: 200, body: bytes, headers: { "access-control-allow-origin": "*" } });
    } catch { return r.fulfill({ status: 404 }); }
  });
};
step("paste: a pasted entry shows Not reviewed, is fetched and hash-checked, and plays", async () => {
  const u = await person(browser, "paste", undefined, fromLocal(null));
  const fetched: string[] = [];
  u.page.on("request", (r) => /raw\.githubusercontent/.test(r.url()) && fetched.push(rawOf(r.url())));
  await pasteEntry(u.page, demoEntry);
  const t = await body(u.page);
  must(/Not reviewed/.test(t), "a pasted game must say Not reviewed");
  must(/Nobody at Utopia has looked at this game's code/.test(t), "the warning is missing");
  must(!fetched.length, "files were fetched before the person agreed");
  const f = await play(u.page);
  must(["big.js", "game.js", "index.html", "utopia-game.js"].every((p) => fetched.includes(p)), `fetched: ${fetched.join(", ")}`);
  must(!!(await f.evaluate(`typeof window.utopia.save`)), "the pasted game has no bridge");
  await u.ctx.close();
});
step("paste: a file that doesn't match its pinned hash refuses to be added", async () => {
  const u = await person(browser, "paste-bad", undefined, fromLocal("game.js"));
  await pasteEntry(u.page, demoEntry);
  await u.page.getByRole("button", { name: "Add and play" }).click();
  await u.page.getByText(/doesn't match the hash this game was pinned to/).waitFor({ timeout: 15000 });
  must((await u.page.locator('iframe[title="Game"]').count()) === 0, "a game with a bad file got a frame");
  const kept = await u.page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith("utopia:gamefiles:")));
  must(!kept, "a refused game's files were kept");
  await u.ctx.close();
});

// ===== Board: solo, pass and play, your own game
step("board: solo against the AI to the end, rating posts as a score", async () => {
  const u = await person(browser, "solo");
  let f = await install(u.page, "Board");
  await menuTap(f, "solo");
  await f.locator('#screen [data-seg="opp"] button').first().waitFor();
  await menuTap(f, "go");
  await f.waitForFunction("window.__bi.app.state && window.__bi.app.mode === 'solo'");
  f = await frameOf(u.page);
  let done = false;
  for (let i = 0; i < 60 && !done; i++) {
    const t = await bi<{ over: boolean; mine: boolean; turn: number } | null>(f, "{ over: !!a.over, turn: a.state.turn, mine: !a.busy && a.state.turn % a.state.n === 0 }");
    if (t!.over) { done = true; break; }
    if (!t!.mine) { await f.waitForFunction(`window.__bi.app.over || (!window.__bi.app.busy && window.__bi.app.state.turn % window.__bi.app.state.n === 0)`); continue; }
    await move(u.page, f);
    await f.waitForFunction(`window.__bi.app.over || window.__bi.app.state.turn > ${t!.turn}`);
  }
  await f.waitForSelector("#screen .end", { timeout: 20000 });
  must(/wins|win|draw|victory/i.test((await f.locator("#screen .end h2").textContent()) ?? ""), "no result headline");
  const top = (await f.evaluate(`window.utopia.scores()`)) as { me: boolean }[];
  must(top.length >= 1 && top.some((r) => r.me), `the rating wasn't posted: ${JSON.stringify(top)}`);
  await u.ctx.close();
}, "webgl");
step("board: pass and play takes turns on one screen", async () => {
  const u = await person(browser, "pass");
  const f = await install(u.page, "Board");
  await menuTap(f, "pass");
  await menuTap(f, "go");
  await f.waitForFunction("window.__bi.app.state && window.__bi.app.mode === 'pass'");
  const seats: number[] = [];
  for (let i = 0; i < 4; i++) {
    seats.push(await bi<number>(f, "a.state.turn % a.state.n"));
    const m = await move(u.page, f);
    await f.waitForFunction(`window.__bi.app.state.turn > ${m.before}`);
  }
  must(seats.join() === "0,1,0,1", `seats to move were ${seats.join()}`);
  await u.ctx.close();
}, "webgl");
const custom = (patch: (g: Record<string, unknown>) => void) => { const g = JSON.parse(JSON.stringify(board)); patch(g); return JSON.stringify(g); };
async function pasteBoard(f: Frame, text: string) {
  if (!(await f.locator("#paste").count())) await menuTap(f, "paste");
  await f.locator("#paste").fill(text);
  await menuTap(f, "go");
}
step("board: your own game file plays; a bad one shows the checker's words", async () => {
  const u = await person(browser, "custom");
  let f = await install(u.page, "Board");
  const bad = [
    [`{ not json`, /not valid JSON/],
    [custom((g) => { g.board = { shape: "hex", radius: 99 }; }), /radius|too big|at most|6/i],
    [custom((g) => { g.surprise = "script"; }), /surprise|unrecognized|not allowed|unknown/i],
  ] as const;
  for (const [text, want] of bad) {
    await pasteBoard(f, text);
    const said = (await f.locator("#problems").textContent()) ?? "";
    must(want.test(said) && said.trim().length > 12 && !/ZodError|\[object|undefined/.test(said), `the checker said "${said}"`);
    must((await bi<boolean>(f, "!a.state")) && (await f.locator("#paste").count()) === 1, "a bad file left the paste screen");
  }
  await f.locator("#paste").fill(custom((g) => { g.id = "tide-test"; g.name = "Tide Test"; }));
  await menuTap(f, "go");
  await f.waitForFunction("document.querySelector('#screen h1')?.textContent === 'Tide Test'");
  await menuTap(f, "pass");
  await menuTap(f, "go");
  await f.waitForFunction("window.__bi.app.state && window.__bi.app.game.id === 'tide-test'");
  const m = await move(u.page, f);
  await f.waitForFunction(`window.__bi.app.state.turn > ${m.before}`);
  f = await frameOf(u.page);
  await u.ctx.close();
}, "webgl");

// ===== Board rooms: three people
const room = async () => {
  const wide = await person(browser, "A", { width: 375, height: 812 }); // phones all round: three software-rendered boards at 1440 px would starve a busy machine
  const phoneB = await person(browser, "B", { width: 375, height: 812 });
  const phoneC = await person(browser, "C", { width: 375, height: 812 });
  const stamp = Date.now().toString(36);
  const people = [wide, phoneB, phoneC];
  for (const p of people) await sync(p.page, `g${p.label}${stamp}`);
  const [fa, fb, fc] = [await install(wide.page, "Board"), await install(phoneB.page, "Board"), await install(phoneC.page, "Board")];
  const frames: Frame[] = [fa, fb, fc];
  // A creates a Beacon Isles room and invites B and C
  await menuTap(fa, "online");
  await menuTap(fa, "create");
  const box = fa.locator("#invite");
  await box.waitFor({ timeout: 20000 });
  const invite = await box.inputValue();
  must(invite.length > 20, "the lobby shows no invite");
  must((await fa.evaluate(`document.querySelector('#screen h1, #screen .big-code')?.textContent`)) !== null, "no room code");
  for (const f of [fb, fc]) {
    await menuTap(f, "online");
    await f.locator("#code").fill(invite);
    await menuTap(f, "join");
  }
  await Promise.all(frames.map((f) => f.waitForFunction("window.__bi.app.doc && window.__bi.app.doc.players.length === 3", undefined, { timeout: 60000, polling: 500 })));
  const gameId = await bi<string>(fa, "a.doc.game.id");
  must(gameId === "beacon-isles", `room game is ${gameId}`);
  await menuTap(fa, "go");
  await Promise.all(frames.map((f) => f.waitForFunction("window.__bi.app.state && window.__bi.app.doc.status === 'play'", undefined, { timeout: 60000, polling: 500 })));
  // take turns to the end; C reloads mid-game
  let reloaded = false;
  const total = 30;
  for (let i = 0; i < total; i++) {
    const seat = i % 3;
    const p = people[seat];
    await frames[seat].waitForFunction(`window.__bi.app.state && window.__bi.app.state.turn === ${i} && !window.__bi.app.busy`, undefined, { timeout: 60000, polling: 400 });
    if (i === 12 && !reloaded) { // it is A's turn; C reloads now, with the game half played
      reloaded = true;
      await phoneC.page.reload({ waitUntil: "networkidle" });
      frames[2] = await play(phoneC.page); // the permission screen again, then the game; it finds its room by itself
      await frames[2].waitForFunction(`window.__bi.app.doc && window.__bi.app.doc.status === 'play' && window.__bi.app.doc.moves.length >= ${i}`, undefined, { timeout: 60000, polling: 500 });
      must((await bi<string>(frames[2], "B.me.id")) === (await bi<string>(frames[2], "a.doc.players[2].id")), "the reloaded player is not in the same seat");
    }
    await move(p.page, frames[seat]);
    await Promise.all(frames.map((f) => f.waitForFunction(`window.__bi.app.doc.moves.length > ${i}`, undefined, { timeout: 60000, polling: 400 })));
  }
  await Promise.all(frames.map((f) => f.waitForSelector("#screen .end", { timeout: 60000 })));
  const logs = await Promise.all(frames.map((f) => bi<string>(f, "JSON.stringify(a.doc.moves.map((m) => [m[0], m[1]]))")));
  must(logs.every((l) => l === logs[0]) && JSON.parse(logs[0]).length === total, `move logs differ or are short: ${logs.map((l) => JSON.parse(l).length).join("/")}`);
  const ends = await Promise.all(frames.map((f) => f.evaluate(`[...document.querySelectorAll('#screen .sc-row')].map((r) => r.textContent.replace(/\\s+/g, ' ').trim() + (r.classList.contains('win') ? ' WIN' : '')).join('|')`)));
  must(ends.every((e) => e === ends[0]) && /WIN/.test(String(ends[0])), `results differ: ${ends.join(" // ")}`);
  for (const p of people) await p.ctx.close();
};
step("board room: 3 people play Beacon Isles to the end, same log and winner; a reload mid-game resumes", room, "webgl");
step("board room: a late joiner gets the game file from the room", async () => {
  const a = await person(browser, "late-A"), b = await person(browser, "late-B", { width: 375, height: 812 });
  await sync(a.page, `la${Date.now().toString(36)}`);
  await sync(b.page, `lb${Date.now().toString(36)}`);
  const fa = await install(a.page, "Board"), fb = await install(b.page, "Board");
  await pasteBoard(fa, custom((g) => { g.id = "late-isles"; g.name = "Late Isles"; }));
  await fa.waitForFunction("document.querySelector('#screen h1')?.textContent === 'Late Isles'");
  await menuTap(fa, "online");
  await menuTap(fa, "create");
  const invite = await fa.locator("#invite").inputValue();
  must(!(await bi<boolean>(fb, "B.games.some((g) => g.id === 'late-isles')")), "B already has the game (test is void)");
  await menuTap(fb, "online");
  await fb.locator("#code").fill(invite);
  await menuTap(fb, "join");
  await fb.waitForFunction("window.__bi.app.doc && window.__bi.app.game && window.__bi.app.game.id === 'late-isles'", undefined, { timeout: 60000, polling: 500 });
  must((await fb.evaluate(`document.querySelector('#screen .big-code') !== null`)) && /Late Isles|late-isles/.test(await bi<string>(fb, "document.title + a.game.name")), "B's lobby doesn't show the room's game");
  await a.ctx.close(); await b.ctx.close();
});
step("board room: conflicting moves from two devices of one player resolve the same everywhere", async () => {
  const mk = (l: string, s = { width: 1280, height: 800 }) => person(browser, l, s);
  const a = await mk("cf-A"), b = await mk("cf-B");
  const stamp = Date.now().toString(36);
  await sync(a.page, `ca${stamp}`);
  await sync(b.page, `cb${stamp}`);
  const fa = await install(a.page, "Board"), fb = await install(b.page, "Board");
  await menuTap(fa, "online");
  await menuTap(fa, "create");
  const invite = await fa.locator("#invite").inputValue();
  await menuTap(fb, "online");
  await fb.locator("#code").fill(invite);
  await menuTap(fb, "join");
  await fa.waitForFunction("window.__bi.app.doc && window.__bi.app.doc.players.length === 2", undefined, { timeout: 60000, polling: 500 });
  // B's second device: the same player (the save carries the player's id), another browser context
  const bId = await bi<string>(fb, "B.me.id");
  const b2 = await mk("cf-B2");
  await sync(b2.page, `cb2${stamp}`);
  const id = listed("Board").utopia.id;
  await fb.waitForFunction("true");
  await b.page.waitForFunction((k) => (localStorage.getItem(k) ?? "").includes('"me"'), `utopia:data:wg-${id}`, { timeout: 20000 });
  const slot = await b.page.evaluate((k) => localStorage.getItem(k), `utopia:data:wg-${id}`);
  await b2.page.goto(`${url}/discover`, { waitUntil: "networkidle" });
  await b2.page.evaluate(([k, v]) => localStorage.setItem(k, v as string), [`utopia:data:wg-${id}`, slot] as const);
  await openFromDiscover(b2.page, "Board");
  const fb2 = await play(b2.page);
  must((await bi<string>(fb2, "B.me.id")) === bId, "the second device is not the same player");
  await menuTap(fb2, "online");
  await fb2.locator("#code").fill(invite);
  await menuTap(fb2, "join");
  await fb2.waitForFunction("window.__bi.app.doc", undefined, { timeout: 60000, polling: 500 });
  await menuTap(fa, "go");
  const all = [fa, fb, fb2];
  await Promise.all(all.map((f) => f.waitForFunction("window.__bi.app.state && window.__bi.app.doc.status === 'play'", undefined, { timeout: 60000, polling: 500 })));
  await fa.waitForFunction("window.__bi.app.doc.moves.length === 0");
  await move(a.page, fa); // A's turn, then B's: both of B's devices move at once
  await Promise.all(all.map((f) => f.waitForFunction("window.__bi.app.doc.moves.length === 1", undefined, { timeout: 60000, polling: 400 })));
  const cells = await Promise.all([fb, fb2].map((f) => bi<number[]>(f, "a.rs.cells.map((c, i) => i).filter((i) => window.__bi.app.state.h[i] === 0)")));
  const [c1, c2] = [cells[0][0], cells[0][cells[0].length - 1]];
  await Promise.all([move(b.page, fb, c1), move(b2.page, fb2, c2)]);
  await Promise.all(all.map((f) => f.waitForFunction("window.__bi.app.doc.moves.length >= 2", undefined, { timeout: 60000, polling: 400 })));
  const settled = async () => (await Promise.all(all.map((f) => bi<string>(f, "JSON.stringify(a.doc.moves)")))).every((l, _, r) => l === r[0]);
  const t0 = Date.now();
  while (!(await settled())) { must(Date.now() - t0 < 60000, "the devices never agreed on the move log"); await fa.waitForFunction("true"); }
  const logs = await Promise.all(all.map((f) => bi<[number, string, number][]>(f, "a.doc.moves")));
  must(logs[0].length === 2 && [c1, c2].includes(logs[0][1][0]), `log after the conflict: ${JSON.stringify(logs[0])}`);
  await a.ctx.close(); await b.ctx.close(); await b2.ctx.close();
});

