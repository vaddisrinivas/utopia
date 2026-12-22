// The TV with a remote's keys only (docs/decisions/0034-tv.md): home, an app, its settings, back, the Games hub, a game, live play. Every step moves focus by arrows and presses Select; nothing is clicked.
//   tsx scripts/tv-check.mts web [url=http://localhost:8211]     the web build in a browser, arrow keys, Enter, Backspace
//   tsx scripts/tv-check.mts android [apk] [metro-port=8213]   a headless Android TV emulator (AVD utopia-tv, read-only), adb input keyevent; shuts it down after.
//     The apk is a debug build (it loads its JavaScript from `npx expo start --port <metro-port>`, which must be running).
// Screenshots go to review/tv/.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { gameId, parseEntry } from "@utopia/spec/gameEntry";

const [mode = "web", arg1, arg2] = process.argv.slice(2), out = "review/tv";
mkdirSync(out, { recursive: true });
const ok: string[] = [], bad: string[] = [];
const expect = (name: string, pass: boolean) => (pass ? ok : bad).push(name);

/** What a remote has: its keys, what has focus, whether some text is on screen, a picture. */
type Remote = { press(k: "up" | "down" | "left" | "right" | "ok" | "back"): Promise<void>; focus(): Promise<string>; has(text: string): Promise<boolean>; shot(name: string): Promise<void> };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const same = (a: string, m: string | RegExp) => (typeof m === "string" ? a === m || a.startsWith(m) : m.test(a));

/** Arrows toward `label`, a depth-first search with the remote's own keys: each press must move focus; a dead end steps back. Fails after `max` presses or when nowhere is left. Returns the presses it took. */
async function reach(r: Remote, label: string | RegExp, max = 120): Promise<number> {
  const order = ["down", "right", "left", "up"] as const, back = { down: "up", up: "down", left: "right", right: "left" } as const;
  const tried = new Map<string, Set<string>>(), trail: (keyof typeof back)[] = [];
  let at = await r.focus(), presses = 0;
  while (presses < max) {
    if (same(at, label)) return presses;
    const t = tried.get(at) ?? tried.set(at, new Set()).get(at)!, d = order.find((x) => !t.has(x));
    if (!d) { // nothing new from here: step back the way we came
      const last = trail.pop();
      if (!last) throw new Error(`nowhere left to go from "${at}" looking for ${label}`);
      await r.press(back[last]); presses++; at = await r.focus();
      continue;
    }
    t.add(d);
    await r.press(d); presses++;
    const now = await r.focus();
    if (now === at) continue; // no move that way
    if (tried.has(now)) { await r.press(back[d]); presses++; at = await r.focus(); continue; } // been there
    trail.push(d); at = now;
  }
  throw new Error(`${label} not reached in ${max} presses (at "${at}")`);
}
async function walk(r: Remote, seed: { game?: string }) {
  const step = async (name: string, f: () => Promise<unknown>) => { try { await f(); expect(name, true); } catch (e) { expect(`${name}: ${(e as Error).message}`, false); } };
  const press = async (k: Parameters<Remote["press"]>[0]) => (await r.press(k), await sleep(900));
  await step("home: focus starts on a tile (Games)", async () => { if (!(await r.focus()).startsWith("Games")) throw new Error(`focus is "${await r.focus()}"`); await r.shot("1-home"); });
  await step("home: Play, Live play and apps are on screen", async () => { for (const t of ["Play", "Live play", "Host a room", "All apps"]) if (!(await r.has(t))) throw new Error(`no "${t}"`); });
  await step("an app opens (arrows to Habits, Select)", async () => { await reach(r, "Habits"); await r.shot("2-focus-on-app"); await press("ok"); if (await r.has("Allow & open")) { await reach(r, "Allow & open"); await press("ok"); } if (!(await r.has("App menu"))) throw new Error("the app page did not open"); await r.shot("3-app"); });
  await step("Back closes the app menu", async () => { await reach(r, "App menu"); await press("ok"); if (!(await r.has("QR code"))) throw new Error("the menu did not open"); if (!(await r.focus())) throw new Error("no focus moved into the menu"); await press("back"); if (await r.has("QR code")) throw new Error("the menu is still open"); });
  await step("its settings open from the app menu", async () => { await reach(r, "App menu"); await press("ok"); await r.shot("4-app-menu"); await reach(r, /^(Settings|Sync)/); await press("ok"); await r.shot("5-app-settings"); if (await r.has("App menu")) throw new Error("still on the app page"); });
  await step("back goes back to the app, then home", async () => { await press("back"); if (!(await r.has("App menu"))) throw new Error("not back on the app page"); await press("back"); if (!(await r.has("Host a room"))) throw new Error("not back home"); await r.shot("6-home-again"); });
  await step("the Games hub opens", async () => { await reach(r, "Games"); await press("ok"); if (!(await r.has("Categories"))) throw new Error("no Discover"); await r.shot("7-games-hub"); });
  if (seed.game) {
    await step(`a game opens (${seed.game}) and shows its permission screen`, async () => { await reach(r, new RegExp(seed.game!)); await press("ok"); if (!(await r.has("Play"))) throw new Error("no Play button"); await r.shot("8-game"); });
    await step("back leaves the game and the hub", async () => { await press("back"); await press("back"); if (!(await r.has("Host a room"))) throw new Error("not back home"); });
  } else expect("a game opens: skipped, no game on this device to seed", true);
  await step("live play opens, and says so when the host isn't registered", async () => { await reach(r, "Host a room"); await press("ok"); if (!(await r.has("Live play isn't on this build yet"))) throw new Error("no live-play screen"); await r.shot("9-live"); await press("back"); });
  await step("Settings opens and goes back", async () => { await reach(r, "Settings"); await press("ok"); if (await r.has("Host a room")) throw new Error("still home"); await r.shot("10-settings"); await press("back"); if (!(await r.has("Host a room"))) throw new Error("not back home"); });
}

if (mode === "web") {
  const url = arg1 ?? "http://localhost:8211", browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, colorScheme: "dark" });
  // the demo game, added as the Games hub would (files and hashes checked when it plays), and the intro off
  const dir = "games/demo", entry = JSON.parse(readFileSync(`${dir}/entry.json`, "utf8")), id = gameId(parseEntry(entry));
  const files = Object.fromEntries((entry.files as { path: string }[]).map((f) => [f.path, readFileSync(`${dir}/files/${f.path}`).toString("base64")]));
  await ctx.addInitScript({ content: `localStorage.setItem("utopia:intro","1");if(!localStorage.getItem("utopia:games")){localStorage.setItem("utopia:games",${JSON.stringify(JSON.stringify([id]))});localStorage.setItem("utopia:gamefiles:${id}",${JSON.stringify(JSON.stringify({ entry, files, reviewed: true, signer: "", at: 1 }))})}` });
  const p = await ctx.newPage(), errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const K = { up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight", ok: "Enter", back: "Backspace" } as const;
  const remote: Remote = {
    press: (k) => p.keyboard.press(K[k]).then(() => sleep(120)),
    focus: () => p.evaluate(() => { const a = document.activeElement as HTMLElement | null; return a && a !== document.body ? a.getAttribute("aria-label") || a.textContent?.trim().slice(0, 60) || a.tagName : ""; }),
    has: (t) => p.evaluate((x) => document.body.innerText.includes(x) || [...document.querySelectorAll("[aria-label]")].some((e) => e.getAttribute("aria-label")?.startsWith(x) && e.getClientRects().length > 0 && !e.closest('[aria-hidden="true"]')) /* screens under the open one stay in the page but are not drawn */, t),
    shot: (n) => p.screenshot({ path: `${out}/web-${n}.png` }).then(() => undefined),
  };
  await p.goto(`${url}/?tv=1`, { waitUntil: "networkidle", timeout: 300000 });
  await sleep(2500); // the first control takes focus on its own
  await walk(remote, { game: "Orb Dash" });
  // arrows never leave the page: they were all preventDefault-ed, and focus is always on something
  expect("no page errors", errors.length === 0);
  if (errors.length) console.log(errors.slice(0, 3).join("\n"));
  await browser.close();
} else if (mode === "android") {
  const adb = (...a: string[]) => execFileSync("adb", ["-s", "emulator-5594", ...a], { encoding: "utf8", maxBuffer: 1 << 26 });
  const running = execFileSync("adb", ["devices"], { encoding: "utf8" }).includes("emulator-5594"); // one already up (a slow machine boots in minutes) is used, and shut down after
  const emu = running ? { kill: () => undefined } : spawn(`${process.env.ANDROID_HOME ?? `${process.env.HOME}/Library/Android/sdk`}/emulator/emulator`, ["-avd", "utopia-tv", "-read-only", "-port", "5594", "-no-window", "-no-audio", "-no-snapshot", "-gpu", "swiftshader_indirect", "-no-boot-anim"], { stdio: "ignore", detached: true });
  const down = () => { try { adb("emu", "kill"); } catch { /* already gone */ } emu.kill(); };
  try {
    for (let i = 0; i < 120; i++) { try { if (adb("shell", "getprop", "sys.boot_completed").trim() === "1") break; } catch { /* not up yet */ } await sleep(3000); }
    const apk = arg1 ?? "android/app/build/outputs/apk/debug/app-debug.apk", pkg = (JSON.parse(readFileSync("brand.json", "utf8")) as { id: string }).id;
    adb("install", "-r", apk);
    adb("reverse", "tcp:8081", `tcp:${arg2 ?? 8213}`); // a debug build asks for Metro on 8081
    adb("shell", "am", "start", "-n", `${pkg}/.MainActivity`);
    await sleep(25000);
    const dump = () => { adb("shell", "uiautomator", "dump", "/sdcard/u.xml"); return adb("shell", "cat", "/sdcard/u.xml"); };
    const nodes = () => [...dump().matchAll(/<node [^>]*>/g)].map((m) => m[0]);
    const attr = (n: string, k: string) => new RegExp(`${k}="([^"]*)"`).exec(n)?.[1] ?? "";
    const KEY = { up: "DPAD_UP", down: "DPAD_DOWN", left: "DPAD_LEFT", right: "DPAD_RIGHT", ok: "DPAD_CENTER", back: "BACK" } as const;
    const remote: Remote = {
      press: async (k) => void adb("shell", "input", "keyevent", KEY[k]),
      focus: async () => { const f = nodes().find((n) => attr(n, "focused") === "true"); return f ? attr(f, "content-desc") || attr(f, "text") : ""; },
      has: async (t) => nodes().some((n) => attr(n, "text").startsWith(t) || attr(n, "content-desc").startsWith(t)),
      shot: async (n) => void writeFileSync(`${out}/android-${n}.png`, execFileSync("adb", ["-s", "emulator-5594", "exec-out", "screencap", "-p"], { maxBuffer: 1 << 26 })),
    };
    await walk(remote, {});
  } finally { down(); }
} else throw new Error(`mode is web or android, not ${mode}`);

for (const o of ok) console.log(`  ok   ${o}`);
for (const b of bad) console.log(`  FAIL ${b}`);
console.log(`${ok.length} passed, ${bad.length} failed (${mode})`);
process.exit(bad.length ? 1 : 0);
