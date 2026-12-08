// Utopia on an iOS simulator (E12): tsx scripts/devices/ios.mts [--device "iPhone 17 Pro Max"] [--app Utopia.app] [--build] [--update] [--keep]
//   [--skip parity,screens,hardware] [--force: boot even with another simulator up]
// Runs on its own simulator, "utopia-<device>" (made once from that device type, so nobody's simulator data is touched), installs a Release build
// with EXPO_PUBLIC_UTOPIA_DEBUG=1, replays the parity recordings on /debug in each recorded zone (Hermes on iOS vs Node), shoots the shell screens
// dark and light, and fakes what the simulator can for Settings › Phone features: location, notifications (local and a simctl push) and Face ID.
// Taps go through Maestro (https://maestro.dev; simctl can't tap): flows are written to review/devices/<os>/flows.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { allowed, baselines, checkParity, expect, finish, flag, log, opt, parityLine, recordings, secs, sh, shrink, skip, until, wait } from "./lib.mts";

const BUNDLE = "dev.utopia.app";
const want = opt("device", "iPhone 17 Pro Max")!, slug = want.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-$/, ""), os = `ios-${slug}`;
const skipped = (opt("skip") ?? "").split(",");
const simctl = (...a: string[]) => sh("xcrun", ["simctl", ...a]);
const trySim = (...a: string[]) => { try { return simctl(...a); } catch { return ""; } };
const MAESTRO = process.env.MAESTRO ?? (existsSync(`${homedir()}/.maestro/bin/maestro`) ? `${homedir()}/.maestro/bin/maestro` : "maestro");

// ---- build ----
/** A Release build for the simulator with the parity screen. Never builds in an ios/ folder this script didn't make. */
function app() {
  const given = opt("app");
  if (given) return given;
  const out = "ios/build/Build/Products/Release-iphonesimulator/Utopia.app", mark = "ios/.utopia-parity";
  if (existsSync(out) && existsSync(mark) && !flag("build")) return out;
  if (existsSync("ios") && !existsSync(mark)) throw new Error("ios/ exists and wasn't made by this script: pass --app, or run in a fresh checkout or worktree");
  const t = Date.now(), env = { ...process.env, EXPO_PUBLIC_UTOPIA_DEBUG: "1", LANG: "en_US.UTF-8", LC_ALL: "en_US.UTF-8", CI: "1" };
  if (!existsSync("ios")) sh("npx", ["expo", "prebuild", "-p", "ios"], { env, stdio: "inherit" }), writeFileSync(mark, "made by scripts/devices/ios.mts\n");
  sh("xcodebuild", ["-workspace", "ios/Utopia.xcworkspace", "-scheme", "Utopia", "-configuration", "Release", "-sdk", "iphonesimulator", "-destination", "generic/platform=iOS Simulator",
    "-derivedDataPath", "ios/build", "CODE_SIGNING_ALLOWED=NO", `ARCHS=${process.arch === "arm64" ? "arm64" : "x86_64"}`, "ONLY_ACTIVE_ARCH=YES", "-quiet"], { env, stdio: "inherit" });
  log(`built ${out} in ${secs(t)}`);
  return out;
}

// ---- simulator ----
type Dev = { udid: string; name: string; state: string; isAvailable: boolean };
const list = () => JSON.parse(simctl("list", "-j", "devices", "devicetypes", "runtimes")) as { devices: Record<string, Dev[]>; devicetypes: { name: string; identifier: string }[]; runtimes: { identifier: string; isAvailable: boolean; platform?: string; name: string; supportedDeviceTypes?: { identifier: string }[] }[] };
/** Our own simulator of that device type, made once from the newest runtime that supports it. */
function device() {
  const all = list(), own = `utopia-${slug}`, mine = Object.values(all.devices).flat().find((d) => d.name === own && d.isAvailable);
  if (mine) return mine.udid;
  const type = all.devicetypes.find((t) => t.name === want);
  const runtime = all.runtimes.filter((r) => r.isAvailable && /iOS/.test(r.name) && (!r.supportedDeviceTypes || r.supportedDeviceTypes.some((t) => t.identifier === type?.identifier))).at(-1);
  if (!type || !runtime) throw new Error(`no simulator type "${want}" with an installed iOS runtime (xcrun simctl list devicetypes)`);
  const udid = simctl("create", own, type.identifier, runtime.identifier).trim();
  log(`made simulator ${own} (${want}, ${runtime.name})`);
  return udid;
}
const state = (udid: string) => Object.values(list().devices).flat().find((d) => d.udid === udid)?.state;

// ---- run ----
const t0 = Date.now(), out = `review/devices/${os}`;
mkdirSync(`${out}/flows`, { recursive: true });
let udid = "", started = false, code = 1;
/** Runs Maestro flows (YAML, one per check) in one session; returns each flow's error, or "" when it passed, and Maestro's output.
 * Screenshots a flow takes land in `${out}/flows/shots`. */
const shotDir = `${process.cwd()}/${out}/flows/shots`;
function maestro(flows: Record<string, string>, during?: () => void) {
  const dir = `${process.cwd()}/${out}/flows/run`, report = `${process.cwd()}/${out}/flows/report.xml`;
  rmSync(dir, { recursive: true, force: true }), mkdirSync(dir, { recursive: true }), mkdirSync(shotDir, { recursive: true }), rmSync(report, { force: true });
  Object.entries(flows).forEach(([n, body], i) => writeFileSync(`${dir}/${String(i).padStart(2, "0")}-${n}.yaml`, `appId: ${BUNDLE}\nname: ${n}\n---\n${body}`));
  return new Promise<Record<string, string> & { log: string }>((done) => {
    const p = spawn(MAESTRO, ["--device", udid, "test", "--format", "junit", "--output", report, dir], { cwd: shotDir, env: { ...process.env, MAESTRO_CLI_NO_ANALYTICS: "1", MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED: "true" }, stdio: ["ignore", "pipe", "pipe"] });
    let text = "";
    p.stdout.on("data", (d) => (text += d)), p.stderr.on("data", (d) => (text += d));
    const tick = during && setInterval(during, 1500);
    p.on("close", () => {
      if (tick) clearInterval(tick);
      writeFileSync(`${out}/flows/maestro.log`, text);
      const xml = existsSync(report) ? readFileSync(report, "utf8") : "";
      done({ log: text, ...Object.fromEntries(Object.keys(flows).map((n) => {
        const m = xml.match(new RegExp(`<testcase[^>]*name="${n}"[^>]*?(/>|>([\\s\\S]*?)</testcase>)`));
        return [n, !m ? `no result (see ${out}/flows/maestro.log)` : /<failure/.test(m[2] ?? "") ? (m[2].match(/<failure[^>]*message="([^"]*)"/)?.[1] ?? "failed") : ""];
      })) });
    });
  });
}
/** A deep link; iOS now asks "Open in Utopia?" for a link from simctl, so Open is tapped when it asks. */
const link = (path: string) => `- openLink: utopia://${path}\n- tapOn: {text: "Open", optional: true}\n`;
// Tap the row's own Test by id (features.tsx sets testID="test:<label>"); a plain rightOf match would pick any Test to the right — e.g. the camera row's, which opens a modal that blocks later flows.
const settings = (row: string) => `- stopApp\n${link("settings/features")}- scrollUntilVisible:\n    element: {text: "${row}"}\n    direction: DOWN\n    timeout: 60000\n    centerElement: true\n- tapOn: {id: "test:${row}"}\n`;
const result = (row: string, re: string, ms = 30000) => `- extendedWaitUntil:\n    visible: {text: '${re}', below: {text: "${row}"}}\n    timeout: ${ms}\n`;
const allow = (label: string) => `- tapOn: {text: "${label}", optional: true}\n`;

/** The text of the view with that testID, out of `maestro hierarchy` (JSON: attributes, children). */
function hierarchyText(json: string, id: string): string {
  const walk = (n: unknown): string | undefined => {
    if (!n || typeof n !== "object") return;
    const a = (n as { attributes?: Record<string, string> }).attributes;
    if (a && (a["resource-id"] === id || a.identifier === id)) return a.text || a.accessibilityText || a.value;
    for (const c of Object.values(n)) { const t = walk(c); if (t) return t; }
  };
  try { return walk(JSON.parse(json.slice(json.indexOf("{")))) ?? ""; } catch { return ""; }
}

async function parity() {
  const t = Date.now();
  // warm Hermes once on /debug before the measured zones: the first cold replay of 21 recordings takes minutes (JIT warm-up), later runs ~30 s
  trySim("terminate", udid, BUNDLE);
  sh("xcrun", ["simctl", "launch", udid, BUNDLE]);
  await wait(3000);
  await maestro({ warmup: link("debug") + `- extendedWaitUntil:\n    visible: {text: '.*match Node.*done.*'}\n    timeout: 240000\n` });
  for (const z of recordings.zones) {
    // the app's zone comes from TZ, which simctl passes on as SIMCTL_CHILD_TZ; a Release build drops console.log, so the line is read off the screen
    trySim("terminate", udid, BUNDLE);
    sh("xcrun", ["simctl", "launch", udid, BUNDLE], { env: { ...process.env, SIMCTL_CHILD_TZ: z } });
    await wait(3000);
    // Wait on the on-screen summary line ("… match Node … done"); the literal "·" trips Maestro's regex, so match around it.
    const r = await maestro({ parity: link("debug") + `- extendedWaitUntil:\n    visible: {text: '.*match Node.*done.*'}\n    timeout: 120000\n` });
    // A Release build drops console.log, so read the parity-result line (debug.tsx keeps it on screen) out of the hierarchy.
    const got = parityLine(r.log) ?? parityLine(`parity-result ${hierarchyText(sh(MAESTRO, ["--device", udid, "hierarchy"]), "parity-result")}`);
    if (r.parity) log(`parity flow: ${r.parity}`);
    checkParity(os, got);
  }
  log(`parity in ${secs(t)}`);
}

const SCREENS = [["home", ""], ["create", "create"], ["settings", "settings"], ["inbox", "inbox"], ["showcase", "app/showcase"]] as const;
async function screens() {
  const t = Date.now(), f = /ipad/i.test(want) ? 2 : 3, shots = baselines(os);
  // the first open of an app asks for consent: allow Showcase once, so its shots show the app
  const consent = await maestro({ consent: `- stopApp\n${link("app/showcase")}- tapOn: "Allow & open"\n` });
  if (consent.consent) log(`couldn't allow Showcase: ${consent.consent}`);
  for (const mode of ["dark", "light"] as const) {
    simctl("ui", udid, "appearance", mode);
    // one Maestro session per mode: each screen by link, shot once it stops moving
    const flow = SCREENS.map(([name, path]) => `${link(path)}- waitForAnimationToEnd:\n    timeout: 8000\n- takeScreenshot: ${name}-${mode}\n`).join("");
    const r = await maestro({ [`screens-${mode}`]: flow });
    if (r[`screens-${mode}`]) expect(`screens ${mode}: ${r[`screens-${mode}`]}`, false);
    for (const [name] of SCREENS) {
      const file = `${shotDir}/${name}-${mode}.png`;
      if (!existsSync(file)) continue;
      const png = readFileSync(file), w = (png.readUInt32BE(16) / f) | 0;
      shots.check(`${name}-${w}-${mode}.png`, shrink(png, f), allowed(name));
      rmSync(file);
    }
  }
  simctl("ui", udid, "appearance", "dark");
  shots.done();
  log(`screens in ${secs(t)}`);
}

async function hardware() {
  const t = Date.now();
  // the app asks for location the moment the features screen renders, so grant it up front; otherwise the system prompt covers the list and the scroll can't find the row
  simctl("privacy", udid, "grant", "location-always", BUNDLE);
  simctl("location", udid, "set", "47.6062,-122.3321");
  // Face ID: enrol a face once; while the Face ID flow runs, keep presenting a matching one
  sh("xcrun", ["simctl", "spawn", udid, "notifyutil", "-s", "com.apple.BiometricKit.enrollmentChanged", "1"]);
  sh("xcrun", ["simctl", "spawn", udid, "notifyutil", "-p", "com.apple.BiometricKit.enrollmentChanged"]);
  const r = await maestro({
    location: settings("GPS location") + result("GPS location", '✓ \\{"lat":47\\.606\\d*,"lng":-122\\.332\\d*\\}'),
    // the local notification fires at 5 s: its result row shows "✓ test" (scheduled) and its banner appears. The banner body isn't in the UI hierarchy on the simulator, so assert the banner's title ("Utopia", which no app screen shows).
    notification: settings("Reminder in 5 s, then daily") + allow("Allow") + result("Reminder in 5 s, then daily", "✓ .*") + `- extendedWaitUntil:\n    visible: "Utopia"\n    timeout: 20000\n`,
    faceid: settings("Face ID / fingerprint") + allow("OK") + allow("Allow") + result("Face ID / fingerprint", "✓ true"),
  }, () => void sh("xcrun", ["simctl", "spawn", udid, "notifyutil", "-p", "com.apple.BiometricKit_Sim.pearl.match"]));
  expect("location: GPS location shows the simulated fix (47.6062, -122.3321)" + (r.location ? `: ${r.location}` : ""), !r.location);
  expect("notification: scheduled, allowed, then its banner appears" + (r.notification ? `: ${r.notification}` : ""), !r.notification);
  expect("Face ID: allowed, then a matching face unlocks" + (r.faceid ? `: ${r.faceid}` : ""), !r.faceid);
  // a push, as APNs would deliver it. Its banner body isn't in the hierarchy and Maestro can't send the app to the background to open Notification Center, so assert the banner's title; push on a timer so one lands while the flow waits.
  writeFileSync(`${out}/push.json`, JSON.stringify({ aps: { alert: { title: "Utopia", body: "Pushed by simctl" } } }));
  const p = await maestro({ push: link("settings") + `- extendedWaitUntil:\n    visible: "Utopia"\n    timeout: 25000\n` }, () => void trySim("push", udid, BUNDLE, `${out}/push.json`));
  expect("push: a simctl push reaches the app and its banner appears" + (p.push ? `: ${p.push}` : ""), !p.push);
  skip("camera", "the iOS simulator has no camera");
  skip("motion", "the iOS simulator has no accelerometer");
  skip("SMS", "iOS apps can't read SMS (P13 autofill only)");
  log(`hardware in ${secs(t)}`);
}

try {
  const file = app();
  udid = device();
  // one simulator at a time (each takes gigabytes): boot ours only when no other is up, unless --force
  const others = Object.values(list().devices).flat().filter((d) => d.state === "Booted" && d.udid !== udid).map((d) => d.name);
  if (state(udid) !== "Booted" && others.length && !flag("force")) throw new Error(`another simulator is booted (${others.join(", ")}): shut it down first, or pass --force`);
  if (state(udid) !== "Booted") {
    const t = Date.now();
    simctl("boot", udid), (started = true);
    simctl("bootstatus", udid, "-b");
    log(`booted utopia-${slug} in ${secs(t)}`);
  }
  simctl("status_bar", udid, "override", "--time", "12:30", "--dataNetwork", "wifi", "--wifiMode", "active", "--wifiBars", "3", "--cellularMode", "active", "--cellularBars", "4", "--batteryState", "charged", "--batteryLevel", "100");
  simctl("ui", udid, "appearance", "dark");
  trySim("uninstall", udid, BUNDLE); // a fresh install each run: no data left from before
  simctl("install", udid, file);
  log(`installed ${file} on utopia-${slug} in ${secs(t0)}`);
  if (!skipped.includes("parity")) await parity();
  if (!skipped.includes("screens")) await screens();
  if (!skipped.includes("hardware")) await hardware();
  code = finish(`${os} (${udid})`);
} catch (e) {
  expect(`run: ${(e as Error).message}`, false);
  code = finish(`${os} (${udid || "no simulator"})`);
} finally {
  if (started && !flag("keep")) trySim("shutdown", udid), log(`shut down utopia-${slug}`);
}
process.exit(code);
