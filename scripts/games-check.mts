// Web games in real browsers (ADR 0026, 0028): tsx scripts/games-check.mts [--browser chromium|webkit|firefox|all] [--app http://localhost:8094] [--relay http://localhost:8787] [--only <step text>]
// Needs the built app with the games catalog (a throwaway key, never a real one), a static server and a relay:
//   UTOPIA_KEY=/tmp/throwaway.key npx tsx scripts/publish.mts --kind games public/catalog-games && npm run build:web
//   node scripts/serve.mjs dist 8094 &   npx tsx scripts/relay.mts 8787 &
// Every browser context is a separate person (own storage, own save, own sync). Steps await conditions, never fixed sleeps.
// A step an engine can't run (no WebGL in this headless build, say) is skipped with its reason printed, never silently.
import { mkdirSync, readFileSync } from "node:fs";
import { chromium, firefox, webkit, type Browser, type BrowserContext, type Frame, type Page } from "playwright";

const flag = (n: string, d: string) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const url = flag("app", "http://localhost:8094"), relay = flag("relay", "http://localhost:8787"), which = flag("browser", "all"), only = flag("only", "");
const engines = { chromium, webkit, firefox };
const names = (which === "all" ? ["chromium", "webkit", "firefox"] : which.split(",")) as (keyof typeof engines)[];
const out = "review/e2e-games";
mkdirSync(out, { recursive: true });

// ---- results
type Result = { name: string; status: "pass" | "fail" | "skip"; note: string; ms: number };
const table: Record<string, Result[]> = {};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const line = (e: unknown) => { const m = String((e as Error)?.message ?? e).split("\n"); return [m[0], m.find((l) => /waiting for|locator\(/.test(l))?.trim()].filter(Boolean).join(" ").slice(0, 300); };
class Skip extends Error {}
const skip = (why: string): never => { throw new Skip(why); };
const verbose = process.argv.includes("--verbose");
const say = (m: string) => verbose && console.log(`        · ${m}`);
const must = (cond: unknown, what: string) => { if (!cond) throw new Error(what); };

// ---- what the build published
const index = (await (await fetch(`${url}/catalog-games/index.json`)).json()) as { apps: { name: string; utopia: { id: string }; url: string }[] };
const listed = (name: string) => index.apps.find((a) => a.name === name)!;
const demoEntry = readFileSync("games/demo/entry.json", "utf8");
const demoFiles = (p: string) => readFileSync(`games/demo/files/${p}`);
const board = JSON.parse(readFileSync("games/board/games/beacon-isles.board.json", "utf8")) as Record<string, unknown>;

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
type Person = Awaited<ReturnType<typeof person>>;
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
  await p.goto(`${url}/discover`, { waitUntil: "networkidle" });
  await p.getByText(/^Games · \d/).first().click();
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
/** The running game's frame, once the shim is in it. */
async function frameOf(p: Page): Promise<Frame> {
  const h = await p.locator('iframe[title="Game"]').elementHandle({ timeout: 90000 }).catch(async (e) => { throw new Error(`no game frame (${line(e)}); frames on the page: ${await p.locator("iframe").count()}; at ${p.url().slice(0, 90)}; it shows: ${(await p.getByRole("button").allTextContents()).filter(Boolean).slice(-3).join(" | ")} ${((await body(p)).replace(/\s+/g, " ").match(/(Couldn't|doesn't|Nothing was added|isn't)[^.]*\./)?.[0] ?? "")}`); });
  must(h, "no game frame on the page");
  const f = (await h!.contentFrame())!;
  await f.waitForFunction(() => !!(window as unknown as { utopia?: { save?: unknown } }).utopia?.save && document.readyState !== "loading");
  return f;
}
/** "Add and play" (or "Play" when it is already here), then the frame. */
async function play(p: Page) {
  await p.getByRole("button", { name: /^(Add and play|Play)$/ }).click({ timeout: 60000 }).catch(async (e) => { throw new Error(`${line(e)}; at ${p.url().slice(0, 80)} buttons: ${(await p.getByRole("button").allTextContents()).filter(Boolean).slice(-4).join(" | ")}; text: ${(await body(p)).replace(/\s+/g, " ").slice(-200)}`); });
  return frameOf(p);
}
const install = async (p: Page, name: string) => { await openFromDiscover(p, name); return play(p); };
/** A screenshot at 1440 px for a page that lives at phone width, then back. */
const shotWide = async (p: Page, browser: string, name: string) => {
  const back = p.viewportSize()!;
  await p.setViewportSize({ width: 1440, height: 900 });
  await p.waitForFunction(() => innerWidth === 1440);
  await shot(p, browser, name);
  await p.setViewportSize(back);
};
const shot = (p: Page, browser: string, name: string) => p.screenshot({ path: `${out}/${browser}-${p.viewportSize()!.width}-${name}.png` });

// ---- the board, from outside the frame
const bi = <T,>(f: Frame, expr: string) => f.evaluate<T>(`(() => { const B = window.__bi, a = B.app; return (${expr}); })()`);
const hasWebGL = (p: Page) => p.evaluate(() => { try { const c = document.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); } catch { return false; } });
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
const turn = (f: Frame) => bi<{ turn: number; mine: boolean; busy: boolean; moves: number; over: boolean } | null>(f, `a.state ? { turn: a.state.turn, mine: !a.over && !a.busy && a.seats[a.state.turn % a.state.n]?.id === B.me.id && !a.seats[a.state.turn % a.state.n]?.ai && (a.mode === "pass" || true), busy: !!a.busy, moves: a.doc ? a.doc.moves.length : a.state.turn, over: !!a.over } : null`);
const tap = (f: Frame, sel: string) => f.locator(sel).click({ timeout: 15000 }).catch(async (e) => { throw new Error(`${line(e)}; the screen shows: ${((await f.evaluate(`document.querySelector("#screen")?.innerText ?? ""`)) as string).replace(/\s+/g, " ").slice(0, 160)}`); });
const menuTap = (f: Frame, a: string) => tap(f, `#screen [data-a="${a}"]`);

// ---- the steps
const steps: { name: string; needs?: "webgl"; run: (c: Ctx) => Promise<void> }[] = [];
type Ctx = { browser: Browser; name: string; webgl: boolean; shared: Record<string, unknown> };
const step = (name: string, run: (c: Ctx) => Promise<void>, needs?: "webgl") => steps.push({ name, run, needs });

// ===== catalog and install
step("catalog: Discover lists Orb Dash and Board under Games", async ({ browser, name }) => {
  const u = await person(browser, "catalog");
  await u.page.goto(`${url}/discover`, { waitUntil: "networkidle" });
  await u.page.getByText(/^Games · \d+$/).first().click();
  for (const g of ["Orb Dash", "Board"]) await u.page.getByText(g, { exact: true }).first().waitFor();
  await shot(u.page, name, "discover-games");
  await u.ctx.close();
  const m = await person(browser, "catalog-375", { width: 375, height: 812 });
  await m.page.goto(`${url}/discover`, { waitUntil: "networkidle" });
  await m.page.getByText(/^Games · \d+$/).first().click();
  await m.page.getByText("Board", { exact: true }).first().waitFor();
  await shot(m.page, name, "discover-games");
  await m.ctx.close();
});
step("install: permission screen, then Add and play (Orb Dash)", async ({ browser, name }) => {
  for (const size of [{ width: 1440, height: 900 }, { width: 375, height: 812 }]) {
    const u = await person(browser, `perm-${size.width}`, size);
    await openFromDiscover(u.page, "Orb Dash");
    const t = await body(u.page);
    must(/Reviewed/.test(t) && !/Not reviewed/.test(t), "a catalog game should say Reviewed");
    must(/Stay offline: no network at all/.test(t) && /Nothing else: no apps, data, files, camera, microphone or accounts/.test(t), "the permission lines are missing");
    await shot(u.page, name, "permission");
    const f = await play(u.page);
    must(await f.evaluate(() => document.title.length > 0 || !!document.body), "the game didn't load");
    await u.ctx.close();
  }
});

// ===== the sandbox, from inside Orb Dash's frame
step("sandbox: exactly allow-scripts; no storage, cookies or parent; undeclared host blocked", async ({ browser }) => {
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
step("sandbox: an oversize save is refused; rate limiting says Too many messages", async ({ browser }) => {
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
step("sandbox: a tampered file refuses to run (on this device, and when adding)", async ({ browser }) => {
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
step("save/load: a save survives a reload", async ({ browser }) => {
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
step("scores: playing a round posts a score", async ({ browser, name }) => {
  const u = await person(browser, "score");
  const f = await install(u.page, "Orb Dash");
  await f.locator("#start").click();
  const box = (await u.page.locator('iframe[title="Game"]').boundingBox())!;
  for (let i = 0; i < 8; i++) await u.page.mouse.move(box.x + 100 + i * 90, box.y + 250 + (i % 2) * 120); // steer
  await f.waitForFunction(() => /Scores: /.test(document.getElementById("log")!.textContent ?? ""), undefined, { timeout: 30000 }); // a round lasts ten seconds
  const top = (await f.evaluate(`window.utopia.scores()`)) as { value: number; me: boolean }[];
  must(top.length === 1 && top[0].me, `the score list is ${JSON.stringify(top)}`);
  await shot(u.page, name, "orb-dash-played");
  await u.ctx.close();
}, "webgl");
step("scores: two people in a shared score list see each other's", async ({ browser }) => {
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
  await p.getByText("Paste link").first().click();
  await p.getByLabel("Link to an app").fill(text);
  await p.getByRole("button", { name: "Open", exact: true }).click();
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
step("paste: a pasted entry shows Not reviewed, is fetched and hash-checked, and plays", async ({ browser, name }) => {
  const u = await person(browser, "paste", undefined, fromLocal(null));
  const fetched: string[] = [];
  u.page.on("request", (r) => /raw\.githubusercontent/.test(r.url()) && fetched.push(rawOf(r.url())));
  await pasteEntry(u.page, demoEntry);
  const t = await body(u.page);
  must(/Not reviewed/.test(t), "a pasted game must say Not reviewed");
  must(/Nobody at Utopia has looked at this game's code/.test(t), "the warning is missing");
  await shot(u.page, name, "paste-not-reviewed");
  must(!fetched.length, "files were fetched before the person agreed");
  const f = await play(u.page);
  must(["game.js", "index.html", "three.min.js", "utopia-game.js"].every((p) => fetched.includes(p)), `fetched: ${fetched.join(", ")}`);
  must(!!(await f.evaluate(`typeof window.utopia.save`)), "the pasted game has no bridge");
  await u.ctx.close();
});
step("paste: a file that doesn't match its pinned hash refuses to be added", async ({ browser }) => {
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
step("board: solo against the AI to the end, rating posts as a score", async ({ browser, name }) => {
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
    if (i === 3) await shot(u.page, name, "board-solo-midgame");
  }
  await f.waitForSelector("#screen .end", { timeout: 20000 });
  must(/wins|win|draw|victory/i.test((await f.locator("#screen .end h2").textContent()) ?? ""), "no result headline");
  await shot(u.page, name, "board-solo-end");
  const top = (await f.evaluate(`window.utopia.scores()`)) as { me: boolean }[];
  must(top.length >= 1 && top.some((r) => r.me), `the rating wasn't posted: ${JSON.stringify(top)}`);
  await u.ctx.close();
}, "webgl");
step("board: pass and play takes turns on one screen", async ({ browser }) => {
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
step("board: your own game file plays; a bad one shows the checker's words", async ({ browser, name }) => {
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
  await shot(u.page, name, "board-bad-file");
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
const room = async (c: Ctx) => {
  const { browser, name } = c;
  const wide = await person(browser, "A", { width: 375, height: 812 }); // phones all round: three software-rendered boards at 1440 px would starve a busy machine; A is widened for its screenshots
  const phoneB = await person(browser, "B", { width: 375, height: 812 });
  const phoneC = await person(browser, "C", { width: 375, height: 812 });
  const stamp = Date.now().toString(36);
  const people = [wide, phoneB, phoneC];
  for (const p of people) await sync(p.page, `g${p.label}${stamp}`);
  const [fa, fb, fc] = [await install(wide.page, "Board"), await install(phoneB.page, "Board"), await install(phoneC.page, "Board")];
  const frames: Frame[] = [fa, fb, fc];
  say("all three have Board open");
  // A creates a Beacon Isles room and invites B and C
  await menuTap(fa, "online");
  await menuTap(fa, "create");
  const box = fa.locator("#invite");
  await box.waitFor({ timeout: 20000 });
  const invite = await box.inputValue();
  must(invite.length > 20, "the lobby shows no invite");
  must((await fa.evaluate(`document.querySelector('#screen h1, #screen .big-code')?.textContent`)) !== null, "no room code");
  await shotWide(wide.page, name, "board-lobby");
  for (const [p, f] of [[phoneB, fb], [phoneC, fc]] as const) {
    await menuTap(f, "online");
    await f.locator("#code").fill(invite);
    await menuTap(f, "join");
  }
  say("invites sent");
  await Promise.all(frames.map((f) => f.waitForFunction("window.__bi.app.doc && window.__bi.app.doc.players.length === 3", undefined, { timeout: 60000, polling: 500 })));
  say("everyone in the lobby");
  await shot(phoneB.page, name, "board-lobby");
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
      await shot(phoneC.page, name, "board-midgame");
      await phoneC.page.reload({ waitUntil: "networkidle" });
      say("C reloaded");
      frames[2] = await play(phoneC.page); // the permission screen again, then the game; it finds its room by itself
      say("C is back in the game");
      await frames[2].waitForFunction(`window.__bi.app.doc && window.__bi.app.doc.status === 'play' && window.__bi.app.doc.moves.length >= ${i}`, undefined, { timeout: 60000, polling: 500 });
      must((await bi<string>(frames[2], "B.me.id")) === (await bi<string>(frames[2], "a.doc.players[2].id")), "the reloaded player is not in the same seat");
    }
    await move(p.page, frames[seat]);
    await Promise.all(frames.map((f) => f.waitForFunction(`window.__bi.app.doc.moves.length > ${i}`, undefined, { timeout: 60000, polling: 400 })));
    say(`move ${i + 1} of ${total} seen by all`);
  }
  await Promise.all(frames.map((f) => f.waitForSelector("#screen .end", { timeout: 60000 })));
  const logs = await Promise.all(frames.map((f) => bi<string>(f, "JSON.stringify(a.doc.moves.map((m) => [m[0], m[1]]))")));
  must(logs.every((l) => l === logs[0]) && JSON.parse(logs[0]).length === total, `move logs differ or are short: ${logs.map((l) => JSON.parse(l).length).join("/")}`);
  const ends = await Promise.all(frames.map((f) => f.evaluate(`[...document.querySelectorAll('#screen .sc-row')].map((r) => r.textContent.replace(/\\s+/g, ' ').trim() + (r.classList.contains('win') ? ' WIN' : '')).join('|')`)));
  must(ends.every((e) => e === ends[0]) && /WIN/.test(String(ends[0])), `results differ: ${ends.join(" // ")}`);
  await shotWide(wide.page, name, "board-room-end");
  await shot(phoneB.page, name, "board-room-end");
  c.shared.room = { people, frames, invite, errors: people.flatMap((p) => p.errors) };
  for (const p of people) await p.ctx.close();
};
step("board room: 3 people play Beacon Isles to the end, same log and winner; a reload mid-game resumes", room, "webgl");
step("board room: a late joiner gets the game file from the room", async ({ browser }) => {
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
step("board room: conflicting moves from two devices of one player resolve the same everywhere", async ({ browser }) => {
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

// ===== run
const only_ = only.toLowerCase();
for (const nm of names) {
  const t0 = Date.now();
  table[nm] = [];
  console.log(`\n== ${nm}`);
  const browser = await engines[nm].launch();
  const probe = await person(browser, "probe");
  await probe.page.goto(`${url}/`, { waitUntil: "domcontentloaded" });
  const webgl = await hasWebGL(probe.page);
  await probe.ctx.close();
  const ctx: Ctx = { browser, name: nm, webgl, shared: {} };
  for (const s of steps) {
    if (only_ && !s.name.toLowerCase().includes(only_)) continue;
    const t = Date.now();
    let r: Result;
    try {
      if (s.needs === "webgl" && !webgl) skip("this headless build has no WebGL, and the game draws with it");
      await s.run(ctx);
      r = { name: s.name, status: "pass", note: "", ms: Date.now() - t };
    } catch (e) {
      r = e instanceof Skip ? { name: s.name, status: "skip", note: e.message, ms: Date.now() - t } : { name: s.name, status: "fail", note: line(e), ms: Date.now() - t };
    }
    table[nm].push(r);
    console.log(`${r.status === "pass" ? "ok  " : r.status === "skip" ? "skip" : "FAIL"} ${(r.ms / 1000).toFixed(1).padStart(6)}s  ${r.name}${r.note ? `\n        ${r.note}` : ""}`);
  }
  await browser.close();
  console.log(`-- ${nm}: ${table[nm].filter((r) => r.status === "pass").length} passed, ${table[nm].filter((r) => r.status === "fail").length} failed, ${table[nm].filter((r) => r.status === "skip").length} skipped in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
}
const failed = Object.values(table).flat().filter((r) => r.status === "fail").length;
process.exit(failed ? 1 : 0);
