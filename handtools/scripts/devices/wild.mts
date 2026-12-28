// TEST-WILD 20 (killed while saving, locking, backing up, updating) and 24 (new phone, 2.8.8 backup) on an emulator or iPhone simulator, never a phone.
//   tsx scripts/devices/wild.mts 20|24 (--apk f --serial emulator-5582 | --ios Utopia.app --sim <udid>) [--publish "<command that puts a newer signed version on the test server>"] [--shots dir]
// One line per case: OK, RED or NOT CHECKED, with a screenshot of the end state. Exit 1 for any RED, 2 when nothing is red but something wasn't checked.
// A tap whose text isn't there is NOT CHECKED, not RED: look at the screenshot and fix the text here.
import { execSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { args, opt, sh, wait } from "./lib.mts";

const BRAND = JSON.parse(readFileSync("brand.json", "utf8")) as { id: string; scheme: string };
const scenario = args[0], apk = opt("apk"), ios = opt("ios"), serial = opt("serial"), udid = opt("sim"), publish = opt("publish");
if (!["20", "24"].includes(scenario!) || !((apk && serial) || (ios && udid))) throw new Error("usage: wild.mts 20|24 --apk f --serial emulator-N | --ios app --sim udid");
if (serial && !/^emulator-\d+$/.test(serial)) throw new Error("only an emulator, never a phone");
const id = (apk ? serial : udid)!, shots = opt("shots", join(tmpdir(), "wild-shots"))!;
mkdirSync(shots, { recursive: true });
const adb = (...a: string[]) => sh("adb", ["-s", id, ...a], { timeout: 300e3 }), sim = (...a: string[]) => sh("xcrun", ["simctl", ...a], { timeout: 300e3 });
const quiet = (f: () => unknown) => { try { f(); return true; } catch { return false; } };
const kill = () => void quiet(() => (apk ? adb("shell", "am", "force-stop", BRAND.id) : sim("terminate", id, BRAND.id)));
const start = () => (apk ? adb("shell", "monkey", "-p", BRAND.id, "-c", "android.intent.category.LAUNCHER", "1") : sim("launch", id, BRAND.id));
const fresh = () => { quiet(() => (apk ? adb("uninstall", BRAND.id) : sim("uninstall", id, BRAND.id))); if (apk) adb("install", "-g", apk); else sim("install", id, ios!); };
function maestro(...commands: string[]) {
  const flow = join(shots, "flow.yaml");
  writeFileSync(flow, `appId: ${BRAND.id}\n---\n${commands.map((c) => `- ${c}`).join("\n")}\n`);
  return quiet(() => sh(process.env.MAESTRO ?? join(homedir(), ".maestro/bin/maestro"), ["test", "--device", id, flow], { timeout: 300e3, env: { ...process.env, MAESTRO_CLI_NO_ANALYTICS: "1" } }));
}
const see = (text: string, ms = 90000) => `extendedWaitUntil: {visible: "${text}", timeout: ${ms}}`, tap = (text: string) => `tapOn: "${text}"`, maybe = (text: string) => `tapOn: {text: "${text}", optional: true}`;
const HOME = "Get more apps", INTRO = "Start fresh";
const home = () => maestro(see(`${HOME}|${INTRO}`), maybe(INTRO), see(HOME));
const link = (path: string) => [`openLink: ${BRAND.scheme}://${path}`, maybe("Open"), maybe("Allow & open")];
const results: string[] = [];
function say(state: "OK" | "RED" | "NOT CHECKED", name: string, why = "") {
  results.push(state);
  const file = join(shots, `${scenario}-${results.length}.png`);
  quiet(() => (apk ? writeFileSync(file, execSync(`adb -s ${id} exec-out screencap -p`, { maxBuffer: 64e6 })) : sim("io", id, "screenshot", file)));
  console.log(`${state}  ${name}${why ? `  ${why}` : ""}  ${file}`);
}

/** The counting list: every row whose save was seen on screen. Promise 1: each is still there; promise 2: none twice (by eye on the screenshot). */
const rows: string[] = [];
const addRow = (text: string) => [...link("app/notes"), tap("Add.*|New.*"), `inputText: "${text}"`, maybe("Save|Add|Done")];
function add(text: string) { if (!maestro(...addRow(text), ...link("app/notes"), see(text))) return false; rows.push(text); return true; }
/** After a kill: it opens (no blank screen, no crash) and every counted row is there. */
function after(name: string) {
  kill(); start();
  if (!home()) return say("RED", name, "Home never showed after the kill");
  const lost = rows.filter((r) => !maestro(...link("app/notes"), `scrollUntilVisible: {element: "${r}", timeout: 30000}`));
  say(lost.length ? "RED" : "OK", name, lost.length ? `lost: ${lost.join(", ")}` : `${rows.length} rows still there`);
}

async function killed() {
  fresh(); start();
  if (!home() || !add("w20 first") || !add("w20 second")) return say("NOT CHECKED", "20 setup", "could not reach Home and write two notes");
  for (const [i, ms] of [0, 150, 600].entries()) {
    const done = maestro(...addRow(`w20 cut ${i}`));
    await wait(ms); // the kill lands on the save at a different point each time
    after(`20 killed while saving (+${ms} ms)${done ? "" : ", the row was not typed"}`);
  }
  // locking: needs a screen lock on the device, or the app has nothing to lock with
  if (apk) quiet(() => adb("shell", "locksettings", "set-pin", "1111"));
  if (maestro(...link("app/notes"), maybe("More|Menu"), tap("Lock"))) after("20 killed while a lock is turned on");
  else say("NOT CHECKED", "20 killed while a lock is turned on", "no Lock entry found in Notes");
  if (apk) quiet(() => adb("shell", "locksettings", "clear", "--old", "1111"));
  if (maestro(...link("app/backup"), tap("Back up now"))) after("20 killed while a backup is written");
  else say("NOT CHECKED", "20 killed while a backup is written", "no Back up now");
  if (!publish) return say("NOT CHECKED", "20 killed while it updates itself", "no --publish");
  for (const ms of [2000, 8000, 20000]) {
    execSync(publish, { stdio: "ignore", timeout: 300e3 });
    kill(); start(); await wait(ms); // the download runs behind Home
    after(`20 killed while it updates itself (+${ms / 1000} s)`);
  }
}

/** The text of the screen, for reading the recovery key off it. */
const screen = () => sh(process.env.MAESTRO ?? join(homedir(), ".maestro/bin/maestro"), ["--device", id, "hierarchy"], { timeout: 120e3 });
function newPhone() {
  fresh(); start();
  if (!home() || !add("w24 kept")) return say("NOT CHECKED", "24 setup", "could not write on the old phone");
  if (!maestro(...link("app/devices"), maybe("Turn on device keys"), tap("Make a recovery key"))) return say("NOT CHECKED", "24 recovery key", "no Make a recovery key in Devices (does it need sync on first?)");
  const key = /\b(?:[A-Z0-9]{4}[- ]){7}[A-Z0-9]{4}\b|\b[A-Z0-9]{32}\b/.exec(screen())?.[0];
  if (!key || !maestro(tap("Recovery key"), `inputText: "${key}"`, tap("Confirm the key"))) return say("NOT CHECKED", "24 recovery key", "could not read the key or confirm it");
  // the backup goes to the system's share sheet: saved to the device's own files, so it outlives Utopia
  if (!maestro(...link("app/backup"), tap("Back up now"), maybe("Save to Files|Files|Drive"), maybe("On My iPhone|Downloads"), maybe("Save|SAVE"))) return say("NOT CHECKED", "24 backup", "could not save the backup file");
  const restore = (name: string, withKey: boolean) => {
    fresh(); start();
    if (!maestro(see(INTRO), tap("I lost my devices"), tap("From a backup file or folder"), tap("Import"), `tapOn: ".*utopia.*\\\\.(json|zip)|.*utopia.*"`)) return say("NOT CHECKED", name, "could not pick the backup file");
    if (withKey) {
      if (!maestro(maybe("Recovery key"), `inputText: "${key}"`, maybe("Open with the recovery key"), maybe("Merge"), ...link("app/notes"), see("w24 kept"))) return say("RED", name, "the note did not come back");
      return say("OK", name);
    }
    // without the key it must say so, and show nothing it cannot open
    const honest = maestro(see("No key on this device opens that backup.*", 30000));
    say(honest ? "OK" : "NOT CHECKED", name, honest ? "" : "no such message: an unsealed backup opens without a key; read the screenshot");
  };
  restore("24 new phone, backup and recovery key", true);
  restore("24 new phone, backup without the key", false);
}

if (scenario === "20") await killed();
else newPhone();
process.exit(results.includes("RED") ? 1 : results.includes("NOT CHECKED") ? 2 : 0);
