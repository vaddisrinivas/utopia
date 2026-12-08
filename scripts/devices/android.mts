// Utopia on an Android emulator (E12): tsx scripts/devices/android.mts [--profile modern|lowmem] [--serial emulator-5580] [--apk file] [--build]
//   [--update] [--keep] [--force] [--skip parity,screens,hardware] [--only camera,location,battery,notification,fingerprint,motion,sms]
// Boots the profile's emulator (or uses one already running at --serial), installs a build with EXPO_PUBLIC_UTOPIA_DEBUG=1, replays the parity
// recordings on /debug in each recorded zone (Hermes vs Node), shoots the shell screens dark and light, and fakes hardware for Settings › Phone features.
// Phone mode, for a connected phone: scripts/devices/phone.sh. Never touches anything but the one serial it is given.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { allowed, baselines, checkParity, expect, finish, flag, log, opt, parityLine, recordings, secs, sh, shBuf, shrink, skip, until, wait } from "./lib.mts";

const PKG = "dev.utopia.app";
// modern stands in for a Galaxy S23 Ultra or M56 (Android 15/16, plenty of memory); lowmem for a Moto G60 on Android 11/12 (2 GB, a small heap)
const PROFILES = {
  modern: { api: [36, 35], device: "pixel_7_pro", ram: 4096, heap: 512, port: 5580 },
  lowmem: { api: [31], device: "medium_phone", ram: 2048, heap: 128, port: 5582 },
} as const;
const phone = opt("phone"), name = (opt("profile", "modern") ?? "modern") as keyof typeof PROFILES, P = PROFILES[name];
if (!phone && !P) throw new Error(`--profile is one of ${Object.keys(PROFILES).join(", ")}`);
const serial = phone ?? opt("serial", `emulator-${P.port}`)!;
// The emulator path never sends anything to a real phone: it refuses any serial that isn't an emulator's.
if (!phone && !/^emulator-\d+$/.test(serial)) throw new Error(`${serial} is not an emulator; for a phone use scripts/devices/phone.sh`);
const skipped = (opt("skip") ?? "").split(",");
const SDK = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT ?? `${homedir()}/Library/Android/sdk`;
const adb = (...a: string[]) => sh("adb", ["-s", serial, ...a]);
const shell = (cmd: string) => adb("shell", cmd);
const tryShell = (cmd: string) => { try { return shell(cmd); } catch { return ""; } };
const emu = (cmd: string) => (phone ? "" : adb("emu", ...cmd.split(" "))); // the emulator console: fake sensors, GPS, SMS; never on a phone

// Phone mode: every step first checks Utopia is the app in front, and stops if it isn't.
const front = () => tryShell("dumpsys activity activities").match(/(?:mResumedActivity|topResumedActivity)[^\n]*? ([\w.]+)\/[\w.$]+/)?.[1];
const mine = () => {
  if (phone && front() !== PKG) throw new Error(`stopped: ${PKG} is not the app in front of ${serial} (it is ${front() ?? "nothing"})`);
};

// ---- build ----
/** A build of this checkout with the parity screen. Never builds in an android/ folder this script didn't make (the owner's release build lives there). */
function apk() {
  const given = opt("apk");
  if (given) return given;
  const out = "android/app/build/outputs/apk/release/app-release.apk", mark = "android/.utopia-parity";
  if (existsSync(out) && existsSync(mark) && !flag("build")) return out;
  if (existsSync("android") && !existsSync(mark)) throw new Error("android/ exists and wasn't made by this script: pass --apk, or run in a fresh checkout or worktree");
  const t = Date.now(), env = { ...process.env, EXPO_PUBLIC_UTOPIA_DEBUG: "1", NODE_ENV: "production", ANDROID_HOME: SDK, CI: "1" };
  if (!existsSync("android")) sh("npx", ["expo", "prebuild", "-p", "android", "--no-install"], { env, stdio: "inherit" }), writeFileSync(mark, "made by scripts/devices/android.mts\n");
  const abi = process.arch === "arm64" ? "arm64-v8a" : "x86_64";
  sh("./gradlew", ["assembleRelease", `-PreactNativeArchitectures=${abi}`], { cwd: "android", env, stdio: "inherit" });
  log(`built ${out} in ${secs(t)}`);
  return out;
}

// ---- emulator ----
const booted = () => tryShell("getprop sys.boot_completed").trim() === "1";
function avd() {
  const id = `utopia-${name}`, ini = `${homedir()}/.android/avd/${id}.avd/config.ini`, abi = process.arch === "arm64" ? "arm64-v8a" : "x86_64";
  if (existsSync(ini)) return id;
  // Google Play services first: expo-location asks them for a fix, as on the household's phones; plain AOSP images have no GPS for it
  const image = P.api.flatMap((n) => ["google_apis_playstore", "google_apis", "default"].map((tag) => `system-images;android-${n};${tag};${abi}`)).find((k) => existsSync(`${SDK}/${k.split(";").join("/")}`));
  if (!image) throw new Error(`no installed system image for API ${P.api.join(" or ")} (${abi}); install one with sdkmanager`);
  sh(`${SDK}/cmdline-tools/latest/bin/avdmanager`, ["create", "avd", "-n", id, "-k", image, "-d", P.device], { input: "no\n", stdio: ["pipe", "pipe", "pipe"] });
  writeFileSync(ini, readFileSync(ini, "utf8").replace(/^(hw\.ramSize|vm\.heapSize|hw\.camera\.back|hw\.keyboard)=.*\n/gm, "") +
    `hw.ramSize=${P.ram}\nvm.heapSize=${P.heap}\nhw.camera.back=virtualscene\nhw.keyboard=yes\n`);
  log(`made AVD ${id} from ${image}`);
  return id;
}
async function boot() {
  if (booted()) return log(`using ${serial}, already running`), false;
  // one emulator at a time (each takes gigabytes): boot ours only when no other is up, unless --force
  const others = sh("adb", ["devices"]).split("\n").map((l) => l.split("\t")[0]).filter((s) => /^emulator-\d+$/.test(s) && s !== serial);
  if (others.length && !flag("force")) throw new Error(`another emulator is running (${others.join(", ")}): stop it first, or pass --force`);
  const id = avd(), port = serial.split("-")[1], t = Date.now();
  mkdirSync("review/devices", { recursive: true });
  const out = openSync(`review/devices/emulator-${port}.log`, "w");
  spawn(`${SDK}/emulator/emulator`, ["-avd", id, "-port", port, "-no-window", "-no-snapshot", "-wipe-data", "-no-audio", "-no-boot-anim", "-camera-back", "virtualscene",
    "-gpu", "swiftshader_indirect", "-memory", String(P.ram), "-timezone", recordings.zones[0]], { stdio: ["ignore", out, out], detached: true }).unref();
  if (!(await until(booted, 240e3, 2000))) throw new Error(`${serial} didn't boot in 4 minutes (review/devices/emulator-${port}.log)`);
  log(`booted ${id} as ${serial} in ${secs(t)}`);
  return true;
}
/** Quiet, repeatable screens: no animations, the screen on and unlocked. */
function prepare() {
  for (const k of ["window_animation_scale", "transition_animation_scale", "animator_duration_scale"]) shell(`settings put global ${k} 0`);
  shell("settings put global sysui_demo_allowed 1; svc power stayon true; wm dismiss-keyguard; input keyevent 82");
}
/** A fixed status bar (System UI's demo mode; sent just before the shots, as System UI ignores it until it has started). */
const demo = () => ["", "enter", "clock -e hhmm 1230", "battery -e level 100 -e plugged false", "network -e wifi show -e level 4", "network -e mobile show -e datatype none -e level 4", "notifications -e visible false"]
  .forEach((c) => shell(c ? `am broadcast -a com.android.systemui.demo -e command ${c}` : "settings put global sysui_demo_allowed 1"));
/** The emulator's clock at the parity recordings' instant (as scripts/screens.mts does for the web), or back to the host's time. */
const AT = Date.parse("2026-03-08T12:30:00Z");
const clock = (fixed: boolean) => (shell(`settings put global auto_time ${fixed ? 0 : 1}`), shell(`cmd alarm set-time ${fixed ? AT : Date.now()}`));
/** Enrols a fingerprint through Settings' own screens: a PIN first, then the virtual sensor touched until it's added. Each boot wipes it. */
async function enrol() {
  shell("locksettings set-pin 1111");
  shell("am start -a android.settings.FINGERPRINT_ENROLL");
  for (let i = 0; i < 40; i++) {
    await wait(1200);
    const nodes = await screen(), say = nodes.map(label).join("\n"), button = find(nodes, /^(more|i agree|agree|next|start|continue)$/i);
    if (/fingerprint added/i.test(say)) return tap(find(nodes, /^done$/i) ?? nodes[0]), true;
    if (/enter your pin|re-enter your pin|confirm your pin/i.test(say)) shell("input text 1111; input keyevent 66");
    else if (button) tap(button);
    else emu("finger touch 1"), await wait(500), emu("finger remove 1");
  }
  return false;
}
/** Sets the zone the way Settings does (the app process must restart to see it). */
function zone(z: string) {
  shell("settings put global auto_time_zone 0");
  tryShell(`cmd alarm set-timezone ${z}`);
  if (tryShell("getprop persist.sys.timezone").trim() !== z) tryShell(`service call alarm 3 s16 ${z}`);
  return tryShell("getprop persist.sys.timezone").trim() === z;
}

// ---- the app ----
const open = (path: string, cold = true) => (cold && !phone && shell(`am force-stop ${PKG}`), mine(), shell(`am start -W -a android.intent.action.VIEW -d 'utopia://${path}' ${PKG}`));
type Node = { text: string; desc: string; pkg: string; b: number[] };
const unxml = (s: string) => s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
/** The views on screen, in document order (uiautomator lists only what's visible). */
async function screen(): Promise<Node[]> {
  const xml = await until(() => (shell("uiautomator dump /data/local/tmp/ui.xml"), adb("exec-out", "cat /data/local/tmp/ui.xml")), 10e3);
  return [...(xml ?? "").matchAll(/<node [^>]*>/g)].map(([n]) => {
    const a = (k: string) => { const m = n.match(new RegExp(` ${k}=(?:"([^"]*)"|'([^']*)')`)); return unxml(m?.[1] ?? m?.[2] ?? ""); }; // '…' when the value holds a "
    return { text: a("text"), desc: a("content-desc"), pkg: a("package"), b: (a("bounds").match(/\d+/g) ?? []).map(Number) };
  });
}
const label = (n: Node) => n.text || n.desc;
const find = (nodes: Node[], want: string | RegExp) => nodes.find((n) => (typeof want === "string" ? label(n) === want : want.test(label(n))));
const tap = (n: Node) => (mine(), shell(`input tap ${(n.b[0] + n.b[2]) >> 1} ${(n.b[1] + n.b[3]) >> 1}`));
const size = () => (shell("wm size").match(/(\d+)x(\d+)\s*$/) ?? [0, 1080, 2400]).slice(1).map(Number);
const density = () => +(shell("wm density").match(/(\d+)\s*$/)?.[1] ?? 420);
/** Shoots until two shots in a row match, so a late font, image or animation can't make a flaky baseline. */
async function steady() {
  let last = shBuf("adb", ["-s", serial, "exec-out", "screencap -p"]);
  for (let i = 0; i < 20; i++) {
    await wait(400);
    const next = shBuf("adb", ["-s", serial, "exec-out", "screencap -p"]);
    if (next.equals(last)) return next;
    last = next;
  }
  return last;
}

async function parity() {
  const t = Date.now();
  for (const z of phone ? [""] : recordings.zones) {
    if (z && !zone(z)) { expect(`${z}: set the emulator's time zone`, false); continue; }
    adb("logcat", "-c");
    open("debug", !phone);
    const got = await until(() => parityLine(adb("logcat", "-d", "-s", "ReactNativeJS:I")), 90e3, 1000);
    checkParity(`android-${name}`, got);
  }
  log(`parity in ${secs(t)}`);
}

const SCREENS = [["home", ""], ["create", "create"], ["settings", "settings"], ["inbox", "inbox"], ["showcase", "app/showcase"]] as const;
async function screens() {
  const t = Date.now(), [w] = size(), f = Math.max(1, Math.round(density() / 160)), host = process.platform === "darwin" ? "mac" : process.platform;
  // a phone shows its owner's own apps and data: its shots are only saved for a look (review/devices/phone-<model>), never compared or committed
  const dir = `review/devices/phone-${shell("getprop ro.product.model").trim().replace(/\W+/g, "-")}`;
  const shots = phone ? { check: (file: string, png: Buffer) => (mkdirSync(dir, { recursive: true }), writeFileSync(`${dir}/${file}`, png)), done: () => log(`saved the phone's screens in ${dir}`) } : baselines(`android-${name}-${host}`);
  if (!phone) demo(), zone(recordings.zones[0]); // parity left the last recorded zone
  // drawn: a few of the app's own labels on screen (a just-started app shows a steady blank frame first)
  const drawn = () => until(async () => (await screen()).filter((n) => n.pkg === PKG && label(n)).length >= 3, 30e3, 1000);
  try {
    for (const mode of phone ? ["as-is"] : ["dark", "light"]) {
      if (!phone) shell(`cmd uimode night ${mode === "dark" ? "yes" : "no"}`);
      for (const [shot, path] of SCREENS) {
        if (!phone) clock(true); // set again for each screen: Home's clock reads the same minute in every shot
        open(path);
        await drawn();
        const allow = !phone && find(await screen(), "Allow & open"); // the first open of an app asks for consent (on a phone, that is its owner's to give)
        if (allow) tap(allow), await wait(1000), await drawn();
        await wait(1500);
        shots.check(`${shot}-${Math.round(w / f)}-${mode}.png`, shrink(await steady(), f), allowed(shot));
      }
    }
  } finally {
    if (!phone) shell("cmd uimode night no"), clock(false);
  }
  shots.done();
  log(`screens in ${secs(t)}`);
}

/** Settings › Phone features: scroll down to the row (from where the last check left Settings, else from the top), tap its Test, and return
 * the line the row shows when it's done. Checks run in the rows' order, so each scroll is short. */
let onSettings = false;
async function feature(row: string, during?: () => Promise<unknown>, ms = 30e3) {
  const [w, h] = size(), mid = (n: Node) => n.b[1] + n.b[3];
  let test: Node | undefined, last = "", fresh = !onSettings;
  if (fresh) open("settings/features"), await wait(2500);
  for (let i = 0; i < 40 && !test; i++) {
    const nodes = await screen(), at = find(nodes, row), sig = nodes.map(label).join("|");
    // the row's own Test: the nearest one level with the label, fully on screen
    test = at && nodes.filter((n) => label(n) === "Test" && n.b[3] < h * 0.92 && Math.abs(mid(n) - mid(at)) < (at.b[3] - at.b[1]) * 3).sort((a, b) => Math.abs(mid(a) - mid(at)) - Math.abs(mid(b) - mid(at)))[0];
    if (test) break;
    if (sig === last) { // the end of Settings: start again from the top, once. Swipe back up: a deep link to the page already open keeps its scroll
      if (fresh) break;
      for (let j = 0, prev = ""; j < 15; j++) {
        mine(), shell(`input swipe ${w >> 1} ${(h * 0.3) | 0} ${w >> 1} ${(h * 0.8) | 0} 200`), await wait(300);
        const s = (await screen()).map(label).join("|");
        if (s === prev) break;
        prev = s;
      }
      (fresh = true), (last = "");
      continue;
    } else mine(), shell(`input swipe ${w >> 1} ${(h * 0.8) | 0} ${w >> 1} ${(h * 0.3) | 0} 400`), await wait(300);
    last = sig;
  }
  onSettings = true;
  if (!test) return `✗ no "${row}" row with a Test button in Settings`;
  tap(test);
  await during?.();
  return (await until(async () => {
    const all = await screen(), i = all.findIndex((n) => label(n) === row), next = all.slice(i + 1).find((n) => n.text);
    return i >= 0 && next && /^[✓✗]|^Cancelled$/.test(next.text) ? next.text : undefined;
  }, ms, 1000)) ?? `✗ no result for "${row}" in ${ms / 1000} s`;
}
const shown = (s: string) => s.slice(0, 80);

async function hardware() {
  const t = Date.now(), gms = phone || !!tryShell("pm path com.google.android.gms").trim(), only = opt("only")?.split(","), want = (k: string) => !only || only.includes(k);
  const finger = !phone && want("fingerprint") && (await enrol());
  let r: string;
  if (!phone && want("camera")) {
    // camera: the system camera app, looking at the emulator's virtual scene (first, as it's the first row)
    r = await feature("Camera & photos", async () => {
      const take = await until(async () => find(await screen(), /^take photo$/i), 10e3);
      if (!take) return;
      tap(take);
      // the camera app: its shutter, then its "done" tick (ids differ by version, so by description too)
      const shutter = await until(async () => (await screen()).find((n) => /shutter|take photo|capture/i.test(n.desc)), 20e3, 1500);
      if (shutter) tap(shutter); else shell("input keyevent KEYCODE_CAMERA");
      await wait(2500);
      const done = await until(async () => (await screen()).find((n) => /^(done|ok|save|✓)$/i.test(n.desc) || /^(done|ok)$/i.test(n.text)), 15e3, 1500);
      if (done) tap(done);
    }, 60e3);
    expect(`camera: ${shown(r)}`, /^✓ file:/.test(r));
  }

  // location: Seattle, from test providers for gps, network and fused (the app asks Play services for a balanced fix, which a GPS-only
  // `emu geo fix` never gives); fixes keep coming while the app asks
  const SEATTLE = "47.6062,-122.3321", fix = () => ["network", "gps", "fused"].forEach((p) => tryShell(`cmd location providers set-test-provider-location ${p} --location ${SEATTLE}`));
  if (!want("location")) void 0;
  else if (!gms) skip("location", "this image has no Google Play services, which expo-location needs for a fix (use a google_apis image)");
  else {
    if (!phone) {
      shell("appops set com.android.shell android:mock_location allow");
      for (const p of ["network", "gps", "fused"]) tryShell(`cmd location providers add-test-provider ${p}`), tryShell(`cmd location providers set-test-provider-enabled ${p} true`);
      fix();
    }
    // Play services may first ask to turn on its location accuracy: yes, on an emulator only
    r = await feature("GPS location", async () => {
      for (let i = 0; i < 10 && !phone; i++) {
        fix();
        const yes = i % 3 === 0 && find(await screen(), /^(turn on|ok|agree)$/i);
        if (yes) tap(yes);
        await wait(1000);
      }
    }, 45e3);
    if (!phone) for (const p of ["network", "gps", "fused"]) tryShell(`cmd location providers remove-test-provider ${p}`);
    expect(`location: ${shown(r)}`, phone ? r.startsWith("✓ {\"lat\"") : /^✓ \{"lat":47\.606\d*,"lng":-122\.332\d*\}$/.test(r));
  }

  // battery: the emulator's fake battery at 42%
  if (want("battery")) {
    emu("power capacity 42");
    r = await feature("Battery");
    expect(`battery: ${shown(r)}`, phone ? /^✓ \d+$/.test(r) : r === "✓ 42");
  }

  // notifications: scheduled for 5 s on, then found in the notification shade
  if (want("notification")) {
    // Android 14+ starts exact alarms off (SCHEDULE_EXACT_ALARM is a per-app "Alarms & reminders" toggle, not auto-granted),
    // so the app warns with a dialog and the 5 s reminder would fall back to an inexact, delayed alarm. On the emulator, grant it
    // as a user would, so no dialog covers the row and the reminder lands on time within the window below. A real phone is the owner's to set.
    if (!phone) {
      tryShell(`cmd appops set ${PKG} SCHEDULE_EXACT_ALARM allow`);
      tryShell(`pm grant ${PKG} android.permission.POST_NOTIFICATIONS`);
    }
    r = await feature("Reminder in 5 s, then daily");
    const posted = r.startsWith("✓") && (await until(() => shell("dumpsys notification --noredact").includes("Reminders work"), 20e3, 1000));
    expect(`notification: ${shown(r)}, then in the shade: ${!!posted}`, !!posted);
    await wait(6000); // the banner goes, so it can't cover the next row
  }

  if (phone) return log(`hardware in ${secs(t)} (phone mode: location, battery and a notification only)`);

  // biometrics: the fingerprint enrolled above, touched on the emulator's virtual sensor when the system asks
  if (!want("fingerprint")) void 0;
  else if (!finger) skip("fingerprint", "couldn't enrol one through this image's Settings screens");
  else {
    r = await feature("Face ID / fingerprint", async () => { for (let i = 0; i < 3; i++) await wait(2000), emu("finger touch 1"), await wait(300), emu("finger remove 1"); });
    expect(`fingerprint: ${shown(r)}`, r === "✓ true");
  }

  // motion: the accelerometer shaken through the emulator console
  if (want("motion")) {
    r = await feature("Shake within 5 s", async () => {
      await wait(800);
      for (let i = 0; i < 12; i++) emu(`sensor set acceleration ${i % 2 ? "0:9.81:0" : "30:30:30"}`), await wait(120);
      emu("sensor set acceleration 0:9.81:0");
    });
    expect(`motion: ${shown(r)}`, r === "✓ true");
  }

  // SMS: a one-time code arrives (the plumbing for P14's smsCode; Utopia has no op that reads it yet)
  if (want("sms")) {
    emu("sms send 5550100 Your Utopia code is 482916");
    const sms = await until(() => /482916/.test(shell("dumpsys notification --noredact")) || /482916/.test(tryShell("content query --uri content://sms/inbox --projection body")), 30e3, 1500);
    expect("SMS: a one-time code reached the emulator", !!sms);
    skip("SMS code in an app", "no op reads SMS yet (P14 adds smsCode); this check only proves delivery");
  }
  log(`hardware in ${secs(t)}`);
}

// ---- run ----
const t0 = Date.now();
let started = false;
let code = 1;
try {
  if (phone) {
    if (!/^[\w.:-]+$/.test(phone) || !sh("adb", ["devices"]).includes(`${phone}\tdevice`)) throw new Error(`${phone} is not a connected device`);
    mine();
    log(`phone ${phone}: ${shell("getprop ro.product.model").trim()}, Android ${shell("getprop ro.build.version.release").trim()}; Utopia is in front`);
  } else {
    const file = apk();
    started = await boot();
    prepare();
    tryShell(`pm uninstall ${PKG}`); // a fresh install each run: no data left from before
    adb("install", "-g", file); // -g grants every permission it asks for: no system dialogs in the way
    log(`installed ${file} on ${serial} (${shell("getprop ro.product.model").trim()}, API ${shell("getprop ro.build.version.sdk").trim()}) in ${secs(t0)}`);
  }
  if (!skipped.includes("parity")) await parity();
  if (!skipped.includes("screens")) await screens();
  if (!skipped.includes("hardware")) await hardware();
  code = finish(phone ? `android phone ${phone}` : `android-${name} (${serial})`);
} catch (e) {
  expect(`run: ${(e as Error).message}`, false);
  code = finish(phone ? `android phone ${phone}` : `android-${name} (${serial})`);
} finally {
  if (started && !flag("keep")) {
    try { emu("kill"); } catch { /* already gone */ }
    await until(() => !sh("adb", ["devices"]).includes(serial), 30e3, 1000);
    log(`shut down ${serial}`);
  }
}
process.exit(code);
