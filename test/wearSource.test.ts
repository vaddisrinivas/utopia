// @isolate (the shared project's setup hook times out on a busy machine)
// The Wear app can't be run here: what Android requires of its manifest and calls is read from the sources.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const src = (f: string) => readFileSync(`plugins/wear/src/main/${f}`, "utf8");
const manifest = src("AndroidManifest.xml"), kt = (f: string) => src(`java/dev/utopia/wear/${f}.kt`);
const declares = (p: string) => manifest.includes(`<uses-permission android:name="${p}"`);

describe("wear alarms, timers and heart rate", () => {
  it("declares the exact alarm permission and sets an alarm clock only when allowed", () => {
    expect(declares("android.permission.SCHEDULE_EXACT_ALARM")).toBe(true);
    expect(kt("Ops")).toMatch(/canScheduleExactAlarms\(\)[\s\S]*setAlarmClock/);
  });
  it("asks for notifications when a timer or an alarm is set", () => {
    expect(kt("Ops")).toMatch(/requestPermissions\(arrayOf\(Manifest\.permission\.POST_NOTIFICATIONS\)/);
    expect(kt("Today")).toContain("Ops.askToNotify");
    expect(kt("Media")).toContain("Ops.askToNotify");
  });
  it("sets timers and alarms again after a restart", () => {
    expect(declares("android.permission.RECEIVE_BOOT_COMPLETED")).toBe(true);
    expect(manifest).toContain("android.intent.action.BOOT_COMPLETED");
  });
  it("asks for heart rate by the name Wear OS 6 knows, everywhere", () => {
    expect(declares("android.permission.health.READ_HEART_RATE")).toBe(true);
    for (const f of ["Today", "Controller", "Workout"]) expect(kt(f)).not.toContain("Manifest.permission.BODY_SENSORS");
  });
});

it("is built for 32-bit watches too", () => expect(readFileSync("plugins/wear/build.gradle", "utf8")).toMatch(/abiFilters .*"armeabi-v7a"/));

describe("wear workout", () => {
  it("runs in a foreground service, keeps its route on disk and checks that it started", () => {
    expect(manifest).toMatch(/<service android:name="\.Track"[^>]*foregroundServiceType="health\|location"/);
    expect(kt("Workout")).toMatch(/startForeground\(/);
    expect(kt("Workout")).toContain("route(ctx).appendText");
    expect(kt("Workout")).toContain("result.get()");
    expect(kt("Workout")).not.toContain("override fun onDestroy");
  });
});
