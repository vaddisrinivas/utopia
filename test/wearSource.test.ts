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
  it("and after a change of the time zone or the clock, at the same time of day (KeptTest.kt has the rule)", () => {
    const rearm = /<receiver android:name="\.Rearm"[\s\S]*?<\/receiver>/.exec(manifest)![0];
    for (const a of ["TIME_SET", "TIMEZONE_CHANGED"]) expect(rearm).toContain(`android.intent.action.${a}"`);
    expect(kt("Ops")).toMatch(/fun rearm[\s\S]{0,250}ringsAt\(/);
  });
  it("runs a game's sensors only while the controller is on screen: the phone repeats its last session with every glance", () => {
    expect(kt("Controller")).toMatch(/fun sensors\(from: Context\) \{\s*val ctx = from\.applicationContext[^\n]*\n\s*val live = live && open\n\s*val wantHr = wantHr && open\n/);
    expect(kt("Controller")).toMatch(/fun stop\(ctx: Context\) \{\s*open = false\b/);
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

describe("an erase from the phone (Wear)", () => {
  const erase = kt("Phone").slice(kt("Phone").indexOf("private fun erase("));
  it("lets go of the engine and the workout before the files go, on the thread that writes them", () => {
    expect(erase).toMatch(/Watch\.forget \{[^\n]*\n\s*Track\.drop\(ctx\)\n\s*ctx\.filesDir\.listFiles/);
    expect(kt("Apps")).toMatch(/fun forget\(erase: \(\) -> Unit\) = onMain \{ h = 0L;[^\n]*openId = null; erase\(\); redraw/);
  });
  it("a reading that comes after a workout was dropped or saved writes nothing", () => {
    expect(kt("Workout")).toContain("app?.takeIf { listening } ?: return");
    for (const f of ["fun drop(", "fun save("]) expect(kt("Workout").slice(kt("Workout").lastIndexOf(f)).split("\n    }")[0]).toContain("hush(ctx)");
  });
});

describe("the Wear app says and shows what is so", () => {
  it("a workout's time ticks while it runs and stands still from End on", () => {
    expect(kt("Workout")).toMatch(/LaunchedEffect\(phase\) \{ while \(phase == "running"\) \{ Track\.tick\(\)/);
    expect(kt("Workout")).toMatch(/fun tick\(\) \{ if \(phase == "running" && !asking\) seconds =/);
    expect(kt("Workout")).toContain('seconds = o.optLong("seconds")');
  });
  it("a workout Health Services no longer runs (an empty battery) ended where it was last written, and an erase ends one from before a restart", () => {
    const w = kt("Workout");
    expect(w).toMatch(/asking = true[\s\S]*getCurrentExerciseInfoAsync\(\)[\s\S]*OWNED_EXERCISE_IN_PROGRESS[\s\S]*if \(!runs && phase == "running"\) \{ hush\(ctx\); phase = "ended"; write\(ctx\)/);
    expect(w).toMatch(/fun drop\(ctx: Context\) \{\n\s*restore\(ctx\)[^\n]*\n\s*if \(phase == "running"\)/);
  });
  it("an unpaired watch opens the app built in, not one sent long ago", () => expect(kt("Apps")).toContain("bundled == null || Mailbox.fed(ctx)"));
  it("so does one whose phone says it holds another pairing, or none; nothing is deleted", () => {
    expect(kt("Phone")).toContain('m.getString("paired")?.let { Mailbox.heard(this, it) }');
    expect(kt("Mailbox")).toMatch(/fun fed\(ctx: Context\): Boolean = pairing\(ctx\)\?\.optString\("room"\)\?\.let \{ it == prefs\(ctx\)\.getString\("phone", it\) \} \?: false/);
    expect(/fun heard\(.*/.exec(kt("Mailbox"))![0]).not.toMatch(/remove|delete|clear/);
  });
  it("a timer or alarm that ends buzzes for ten seconds whether or not it may show a notification, and is set again after an update", () => {
    const done = kt("Ops").slice(kt("Ops").indexOf("class TimerDone"));
    expect(done.match(/^ *Ops\.ring\(ctx\)$/gm)).toHaveLength(2);
    expect(done.indexOf("Ops.hush(ctx)")).toBeLessThan(done.indexOf("nm.cancel(1)"));
    expect(/<receiver android:name="\.Rearm"[^]*?<\/receiver>/.exec(manifest)![0]).toContain("android.intent.action.MY_PACKAGE_REPLACED");
  });
  it("keeps listening after End until the last readings came", () => expect(kt("Workout")).toMatch(/phase == "ended" && update\.exerciseStateInfo\.state\.isEnded\) hush/));
  it("a new glance redraws each app's tile", () => { for (let i = 0; i < 6; i++) expect(kt("Phone")).toContain(`AppTile${i}::class.java`); });
  it("asks held for the relay go back to the phone link when it ends", () => expect(kt("Mailbox")).toMatch(/remove\("pending"\)\.apply\(\)\n\s*Phone\.again\(ctx, left\)/));
  it("runs the version of an app the phone sent before the one built in", () => expect(kt("Apps")).toContain('call(ctx, "open", sent ?: bundled ?: return'));
  it("the tile's Speak works while Today is open", () => expect(kt("Today")).toMatch(/onNewIntent\(intent: Intent\)[^\n]*speak\(\)/));
});
