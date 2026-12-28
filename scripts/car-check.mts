// Cars on an emulator, headless (ADR 0035, docs/guide/cars.md): `npx tsx scripts/car-check.mts [--apk file] [--keep] [--serial emulator-5596]`.
// Boots the Android Automotive AVD (utopia-car, made once from the installed android-automotive image) with no window, installs a Release build
// made by `UTOPIA_CARS=1 scripts/devices/android.sh --build` (without it a build has no car screens or parked app), checks what the manifest declares to a car, then sets the car's gear and speed through the vehicle HAL
// (`cmd car_service inject-vhal-event`) and checks the lock: parked, Utopia runs; driving, the car's restriction covers it. Screenshots: review/car/.
// Never touches a phone: it only talks to an emulator, and shuts down what it started.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";

const arg = (k: string) => (has(k) ? process.argv[process.argv.indexOf(`--${k}`) + 1] : undefined), has = (k: string) => process.argv.includes(`--${k}`);
const SDK = process.env.ANDROID_HOME ?? `${homedir()}/Library/Android/sdk`, SERIAL = arg("serial") ?? "emulator-5596", PORT = SERIAL.split("-")[1], AVD = "utopia-car";
if (!/^emulator-\d+$/.test(SERIAL)) { console.error(`${SERIAL} is not an emulator: this uninstalls Utopia, so it never runs on a real device`); process.exit(2); }
const APK = arg("apk") ?? "android/app/build/outputs/apk/release/app-release.apk", OUT = "review/car", PKG = JSON.parse(execFileSync("node", ["-p", "JSON.stringify(require('./brand.json').id)"]).toString()) as string;
// Vehicle properties (VehicleProperty in the Android Automotive HAL): the gear, and the speed in metres per second
const GEAR = "0x11400400", PARK = 4, DRIVE = 8, SPEED = "0x11600207";

const adb = (...a: string[]) => execFileSync("adb", ["-s", SERIAL, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).replace(/\r/g, "");
const sh = (c: string) => { try { return adb("shell", c); } catch (e) { return String((e as { stdout?: string }).stdout ?? ""); } };
const results: string[] = [];
let failed = false;
const check = (ok: boolean, what: string) => { results.push(`${ok ? "✓" : "✗"} ${what}`); if (!ok) failed = true; };
const shot = (name: string) => writeFileSync(`${OUT}/${name}.png`, execFileSync("adb", ["-s", SERIAL, "exec-out", "screencap", "-p"], { maxBuffer: 1 << 26 }));
const focus = () => sh("dumpsys window | grep -E 'mCurrentFocus|mFocusedApp' | head -3");
const inject = (prop: string, v: string | number) => sh(`cmd car_service inject-vhal-event ${prop} 0 ${v}`);

mkdirSync(OUT, { recursive: true });
let started = false;
if (!adb("devices").includes(SERIAL)) {
  if (!existsSync(`${homedir()}/.android/avd/${AVD}.avd`)) { console.error(`No AVD ${AVD}: install system-images;android-34-ext9;android-automotive;arm64-v8a with sdkmanager and run scripts/devices/surfaces.sh --only car once.`); process.exit(2); }
  spawn(`${SDK}/emulator/emulator`, ["-avd", AVD, "-port", PORT, "-no-window", "-no-snapshot", "-no-audio", "-no-boot-anim", "-gpu", "swiftshader_indirect"], { detached: true, stdio: "ignore" }).unref();
  started = true;
}
try {
  for (let i = 0; i < 150 && !(sh("getprop sys.boot_completed").trim() === "1" && sh("cmd car_service help").includes("inject-vhal-event")); i++) await sleep(4000);
  check(sh("getprop sys.boot_completed").trim() === "1", "the Automotive emulator booted");
  for (const k of ["window_animation_scale", "transition_animation_scale", "animator_duration_scale"]) sh(`settings put global ${k} 0`);
  if (!existsSync(APK)) throw new Error(`no ${APK}: build it with UTOPIA_CARS=1 scripts/devices/android.sh --build, or pass --apk`);
  sh(`pm uninstall ${PKG}`);
  adb("install", "-g", APK);
  check(sh(`pm list packages ${PKG}`).includes(PKG), "installed");

  // what the build tells a car
  const dump = sh(`dumpsys package ${PKG}`);
  check(/android\.hardware\.type\.automotive/.test(sh(`pm dump ${PKG} | grep -i automotive`)) || dump.includes("automotive"), "declares the automotive feature (not required)");
  check(sh(`cmd package query-services -a android.media.browse.MediaBrowserService`).includes(PKG), "a media browser service: audio in the car");
  check(sh(`cmd package query-services -a androidx.car.app.CarAppService`).includes(PKG), "a Car App service: today, places");
  check(sh(`cmd package query-activities -a android.intent.action.MAIN -c android.intent.category.CAR_LAUNCHER`).includes(PKG), "on the car launcher: parked games and apps");

  // parked: Utopia opens and runs
  inject(GEAR, PARK); inject(SPEED, 0);
  await sleep(2000);
  const user = sh("am get-current-user").trim();
  sh(`am start --user ${user} -n ${PKG}/.MainActivity`);
  await sleep(45000); // Utopia starts and draws the back seat
  shot("1-parked");
  const parked = focus();
  check(parked.includes(PKG) && !/ActivityBlockingActivity|DrivingLock/.test(parked), `parked: Utopia is in front (${parked.split("\n")[0].trim().slice(0, 100)})`);

  // driving: the car restricts the screen, and Utopia gives way. Injected the way a drive would: gear to Drive, then speed.
  inject(GEAR, DRIVE); inject(SPEED, 12);
  await sleep(8000);
  shot("2-driving");
  const driving = focus(), ui = (sh("uiautomator dump /sdcard/ui.xml >/dev/null; cat /sdcard/ui.xml"));
  const locked = /ActivityBlockingActivity/.test(driving) || ui.includes("Locked while the car is moving") || !driving.includes(PKG);
  check(locked, `driving: Utopia is not usable (${driving.split("\n")[0].trim().slice(0, 100)})`);
  check(!/Pulse|Games|Back seat/.test(ui) || ui.includes("Locked while the car is moving") || /ActivityBlockingActivity/.test(driving), "driving: none of Utopia's screens are tappable");

  // parked again: back to normal
  inject(SPEED, 0); inject(GEAR, PARK);
  await sleep(8000);
  sh(`am start --user ${user} -n ${PKG}/.MainActivity`);
  await sleep(8000);
  shot("3-parked-again");
  check(focus().includes(PKG) && !/ActivityBlockingActivity/.test(focus()), "parked again: Utopia is back");
  check(!sh("logcat -d -b crash").includes(PKG), "no crash");
} catch (e) {
  check(false, String((e as Error).message ?? e).split("\n")[0]);
} finally {
  if (started && !has("keep")) { try { adb("emu", "kill"); } catch { /* already gone */ } }
}
writeFileSync(`${OUT}/checks.txt`, results.join("\n") + "\n");
console.log(results.join("\n"));
process.exit(failed ? 1 : 0);
