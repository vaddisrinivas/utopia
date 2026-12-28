// Utopia's Mac app (E12): tsx scripts/devices/mac.mts [--screen <display id> | --main] [--build] [--update] [--skip parity,screens]
// The window opens behind everything, without taking focus, on the display --screen names (a CGDirectDisplayID), else on the virtual
// display `scripts/vmac.sh start` made, so nothing shows on the screen someone is using; --main puts it on the main display.
// Wraps the debug web build (EXPO_PUBLIC_UTOPIA_DEBUG=1, review/web-debug) in the Mac app (scripts/mac.sh → review/mac-debug), then drives it through
// its automation hook (desktop/mac/main.swift, UTOPIA_AUTOMATION: a throwaway profile, so your own Utopia data is never seen or changed).
// Replays the parity recordings in WebKit in the Mac's own time zone (Node replays the same zone if it isn't a recorded one), then shoots
// the shell screens at 390 and 1440 px, dark and light, against test/baselines/mac-app.
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { baselines, checkParity, expect, finish, flag, log, opt, parityLine, secs, sh, shrink, skip, until, wait } from "./lib.mts";
const BRAND = JSON.parse(readFileSync("brand.json", "utf8")) as { id: string; macId: string; scheme: string; name: string }; // who this build is (docs/guide/fork.md)

const WEB = "review/web-debug", OUT = "review/mac-debug", ID = `${BRAND.macId}.parity`, BIN = `${OUT}/${BRAND.name}.app/Contents/MacOS/Utopia`, shots = "review/devices/mac-app";
const vmac = `${realpathSync(tmpdir())}/utopia-vmac/display`; // scripts/vmac.sh writes its display's id here
const skipped = (opt("skip") ?? "").split(","), screen = flag("main") ? undefined : opt("screen") ?? (existsSync(vmac) ? readFileSync(vmac, "utf8").trim() : undefined);
const AT = Date.parse("2026-03-08T12:30:00Z"); // the parity recordings' instant, as in scripts/screens.mts
const SEEN = `localStorage.setItem("utopia:intro", "1");`; // the first-run intro is seen already, as in scripts/screens.mts

function build() {
  const t = Date.now();
  if (!existsSync(`${WEB}/index.html`) || flag("build")) {
    sh("npx", ["expo", "export", "-p", "web", "--output-dir", WEB], { env: { ...process.env, EXPO_PUBLIC_UTOPIA_DEBUG: "1" }, stdio: "inherit" });
    sh("node", ["scripts/pwa.mjs", WEB], { stdio: "inherit" });
  }
  if (existsSync(BIN) && !flag("build")) return;
  sh("sh", ["scripts/mac.sh"], { env: { ...process.env, WEB, OUT, ID }, stdio: "inherit" });
  // never the handler for utopia:// links or .utopia.json files (as scripts/vmac.sh does for its copy)
  for (const k of ["CFBundleURLTypes", "CFBundleDocumentTypes", "UTExportedTypeDeclarations"]) try { sh("/usr/libexec/PlistBuddy", ["-c", `Delete :${k}`, `${OUT}/${BRAND.name}.app/Contents/Info.plist`]); } catch { /* not there */ }
  sh("codesign", ["--force", "--deep", "-s", "-", `${OUT}/${BRAND.name}.app`]);
  // WebKit keeps a key for stored CryptoKeys in the login keychain, readable only by the build that made it: a new ad-hoc build would
  // be asked for it (a keychain prompt, and a page that waits). Its own bundle id keeps it apart from the real app; dropping the old key lets this build make its own.
  try { sh("security", ["delete-generic-password", "-a", `com.apple.WebKit.WebCrypto.master+${ID}`], { timeout: 15e3 }); } catch { /* none yet */ }
  log(`built ${OUT}/${BRAND.name}.app in ${secs(t)}`);
}

/** One launch of the app; `inject` runs before every page. Lines it prints: loaded <path>, size, js <value>, shot. */
class Mac {
  p: ChildProcessWithoutNullStreams;
  lines: string[] = [];
  seen = 0;
  constructor(inject = "") {
    this.p = spawn(BIN, screen ? ["--screen", screen] : [], { env: { ...process.env, UTOPIA_AUTOMATION: "1", UTOPIA_INJECT: inject } });
    let rest = "";
    this.p.stdout.on("data", (d) => ((rest += d), (this.lines.push(...rest.split("\n").slice(0, -1))), (rest = rest.slice(rest.lastIndexOf("\n") + 1))));
  }
  /** The next line (after the last one read) that matches. */
  async next(re: RegExp, ms = 30e3) {
    const line = await until(() => this.lines.slice(this.seen).find((l) => re.test(l)), ms, 200);
    if (line === undefined) throw new Error(`the Mac app never printed ${re} (last: ${this.lines.slice(-2).map((l) => l.slice(0, 80)).join(" / ") || "nothing"})`);
    this.seen = this.lines.indexOf(line, this.seen) + 1;
    return line;
  }
  async do(cmd: string, re: RegExp, ms?: number) {
    this.p.stdin.write(`${cmd}\n`);
    return this.next(re, ms);
  }
  /** The first page, shown: a page opened while the app's first start is still under way stays blank. */
  async started() {
    await this.next(/^loaded/);
    const shown = await until(async () => Number((await this.do("js document.body.innerText.trim().length", /^js /)).slice(3)) > 0, 60e3, 500);
    if (!shown) throw new Error("the Mac app's first page stayed blank for 60 s");
    await wait(1500);
  }
  close() {
    this.p.stdin.end();
    return until(() => this.p.exitCode !== null || this.p.signalCode !== null, 5e3).then((done) => done || this.p.kill());
  }
}

async function parity() {
  const t = Date.now(), app = new Mac(SEEN);
  try {
    await app.started();
    await app.do("open /debug", /^loaded/);
    // Asked every 2 s, as scripts/parity-web.mts does: WebKit slows timers in a page nothing is talking to (a window off screen, a locked Mac)
    const read = `js document.querySelector('[data-testid="parity-result"]')?.textContent ?? ""`;
    const got = await until(async () => { const v = (await app.do(read, /^js /)).slice(3); return v.startsWith("{") && JSON.parse(v).done ? v : undefined; }, 300e3, 2000);
    if (!got) throw new Error("the Mac app never finished the replays in 300 s");
    checkParity("mac-app", parityLine(`parity-result ${got}`));
  } finally {
    await app.close();
  }
  log(`parity in ${secs(t)}`);
}

const SCREENS = [["home", "/"], ["create", "/create"], ["settings", "/settings"], ["inbox", "/inbox"], ["showcase", "/app/showcase"]] as const;
const SIZES = [[390, 844], [1440, 800]] as const; // 800 high: the window with its title bar fits a 1440×900 display
const CONSENT = `(() => { const b = [...document.querySelectorAll('[role="button"]')].find((e) => e.textContent.trim() === "Allow & open"); b?.click(); return !!b; })()`;
async function screens() {
  const t = Date.now(), check = baselines("mac-app");
  mkdirSync(shots, { recursive: true });
  for (const mode of ["dark", "light"] as const) {
    // Settings › Appearance, and a clock that runs from AT while the page loads, then stops a minute on (entrance animations finish; clocks agree)
    const app = new Mac(`${SEEN} localStorage.setItem("utopia:theme", "${mode}");
      (() => { const R = Date, s = performance.now(), now = () => { const t = performance.now() - s; return ${AT} + (t < 2500 ? t : 60e3); };
        Date = class extends R { constructor(...a) { super(...(a.length ? a : [now()])); } static now() { return now(); } }; })();`);
    try {
      await app.started();
      for (const [w, h] of SIZES) {
        await app.do(`size ${w} ${h}`, /^size/);
        for (const [name, path] of SCREENS) {
          await app.do(`open ${path}`, /^loaded/);
          await wait(2500);
          if ((await app.do(`js ${CONSENT}`, /^js /)) === "js 1") await wait(2000); // the first open of an app asks for consent
          let last = Buffer.alloc(0), png = last;
          for (let i = 0; i < 20; i++, last = png) { // until two shots in a row match
            await app.do(`shot ${process.cwd()}/${shots}/shot.png`, /^shot/);
            png = readFileSync(`${shots}/shot.png`);
            if (png.equals(last)) break;
            await wait(300);
          }
          check.check(`${name}-${w}-${mode}.png`, shrink(png, Math.round(png.readUInt32BE(16) / w)));
        }
      }
    } finally {
      await app.close();
    }
  }
  check.done();
  log(`screens in ${secs(t)}`);
}

let code = 1;
try {
  if (process.platform !== "darwin") throw new Error("the Mac app runs on macOS only");
  if (!screen && !flag("main")) throw new Error("no display for its window: run `sh scripts/vmac.sh start`, or pass --screen <display id> or --main");
  build();
  for (const [name, run] of [["parity", parity], ["screens", screens]] as const) {
    if (!skipped.includes(name)) await run().catch((e: Error) => expect(`${name}: ${e.message}`, false));
  }
  skip("hardware", "the Mac app is the web build in WebKit: no sensors an emulator could fake (location asks the system, no camera prompt is scripted)");
  code = finish("mac-app");
} catch (e) {
  expect(`run: ${(e as Error).message}`, false);
  code = finish("mac-app");
}
process.exit(code);
