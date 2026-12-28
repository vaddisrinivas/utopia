// @isolate (the shared project's setup hook times out on a busy machine)
// The Apple Watch app can't be run here: the rules its Swift must keep are read from the source, as wearSource.test.ts does for Wear OS.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const swift = (f: string) => readFileSync(`targets/${f}.swift`, "utf8");
const link = swift("watch/Link"), runtime = swift("watch/Runtime"), ops = swift("watch/Ops"), workout = swift("watch/Workout");
/** The text of one function: from its name to the first line that closes it at the same depth. */
const body = (s: string, name: string) => { const from = s.slice(s.indexOf(name)), depth = /( *)[^\n]*$/.exec(s.slice(0, s.indexOf(name)))![1]; return from.slice(0, from.indexOf(`\n${depth}}`)); };

describe("an erase from the iPhone", () => {
  it("closes the open app and its engine, ends a workout and leaves a folder to write to", () => {
    const erase = body(link, "private func erase()");
    for (const s of ["workouts.drop()", "WatchRuntime.shared.reset()", "LocalStore.wipe()"]) expect(erase).toContain(s);
    expect(erase.indexOf("reset()")).toBeLessThan(erase.indexOf("wipe()")); // nothing open can write the old data back
    expect(runtime).toMatch(/static func wipe\(\)[^\n]*removeItem[^\n]*createDirectory/);
    expect(runtime).toMatch(/func reset\(\)[^\n]*w = nil/);
  });
  it("takes back what waits for the iPhone before it says anything, and turns the heart sensor off before the workout's end could turn it on", () => {
    const erase = body(link, "private func erase()"), at = (s: string) => { expect(erase).toContain(s); return erase.indexOf(s); };
    expect(at("outstandingUserInfoTransfers { t.cancel() }")).toBeLessThan(at("mailbox.unpair()"));
    expect(at("pulse(false); apply(on: false, hr: false)")).toBeLessThan(at("workouts.drop()"));
  });
  it("two quick taps start one workout", () => expect(body(workout, "private func begin(")).toMatch(/^[^\n]*\n\s*guard phase == \.idle \|\| phase == \.saved else \{ return \}/));
  it("is done once for one order: the system repeats the last context at every launch", () => {
    expect(link).toMatch(/if at != UserDefaults\.standard\.object\(forKey: "erased"\) as\? Double \{ erase\(\); UserDefaults\.standard\.set\(at, forKey: "erased"\) \}/);
  });
});

describe("the watch says and shows what is so", () => {
  it("runs the version of an app the iPhone sent before the one built in, and once unpaired the one built in: no newer one is sent", () =>
    expect(runtime).toMatch(/let sent = bundled == nil \|\| Mailbox\.fed \? LocalStore\.get\("pkg:\\\(id\)"\) : nil\n.*let pkg = sent \?\? bundled/));
  it("sends a request's method, headers and body", () => { for (const s of ["httpMethod", "setValue", "httpBody"]) expect(body(runtime, "private static func request")).toContain(s); });
  it("doesn't say the iPhone's last answer again at each launch", () => expect(link).toMatch(/private var lastDone: String \{ get \{ UserDefaults/));
  it("is linked at launch, and a notification's Done waits for the link", () => {
    expect(body(swift("watch/UtopiaWatchApp"), "init()")).toContain("l.start()");
    expect(ops).toMatch(/case "check":.*await link\?\.linked\(\);.*ask\(/);
  });
  it("the route goes on with the wrist down, only while a workout runs, with no wider permission", () => {
    const plist = readFileSync("targets/watch/Info.plist", "utf8"), follow = body(workout, "private func follow("), stop = body(workout, "func stop(");
    expect(plist).toMatch(/<key>UIBackgroundModes<\/key>\s*<array>\s*<string>location<\/string>/);
    expect(plist).not.toContain("NSLocationAlways");
    expect(workout).not.toContain("requestAlwaysAuthorization");
    expect(follow).toMatch(/contains\("location"\) == true \{ places\.allowsBackgroundLocationUpdates = true \}\n\s*places\.startUpdatingLocation\(\)/); // without the mode the system ends the app
    expect(stop).toMatch(/places\.stopUpdatingLocation\(\)\n\s*places\.allowsBackgroundLocationUpdates = false/);
    expect(body(workout, "didChangeTo to:")).toMatch(/if to == \.ended .*self\.stop\(/); // one the system ended
  });
  it("a workout goes on after the app died, and a heart rate readout's session doesn't", () => {
    expect(swift("watch/UtopiaWatchApp")).toMatch(/handleActiveWorkoutRecovery\(\) \{ Self\.workouts\?\.recover\(\) \}[^]*@WKApplicationDelegateAdaptor\(Recovery\.self\)[^]*Recovery\.workouts = l\.workouts/);
    expect(body(workout, "func recover()")).toMatch(/forKey: "workout\.on"\) else \{ return s\.end\(\) \}/);
    expect(body(workout, "func stop(")).toContain('removeObject(forKey: "workout.on")');
  });
  it("an iPhone that holds another pairing, or none, sends no newer apps: the one built in opens, and nothing is deleted", () => {
    expect(link).toMatch(/context\["paired"\] as\? String \{ Mailbox\.heard\(p\) \}/);
    expect(runtime).toContain("bundled == nil || Mailbox.fed ?");
    expect(/static func heard\(.*/.exec(swift("watch/Mailbox"))![0]).not.toContain("remove");
    expect(body(swift("watch/Mailbox"), "static var fed")).toContain('p.room == UserDefaults.standard.string(forKey: "mailbox.phone") ?? p.room');
  });
  it("keeps one workout session: heart rate comes from the running workout", () => {
    expect(body(link, "private func beginHR()").match(/workouts\.busy/g)).toHaveLength(2);
    const begin = body(workout, "private func begin(");
    expect(begin.indexOf("phase = .running")).toBeLessThan(begin.indexOf("s.startActivity"));
  });
  it("a live game's end leaves the readout the person turned on", () => expect(body(link, "func apply(")).toContain("else if !pulsing"));
  it("a game survives a redraw of the list and a lowered wrist", () => {
    const games = swift("watch/Games");
    expect(games).toMatch(/@State private var world = World\(\)/);
    expect(games).toMatch(/@State private var sweep = Sweep\(\)/);
    expect(games).toContain("min(0.1, now.timeIntervalSince($0))");
  });
  it("the Smart Stack counts all that is open, not the three rows sent along", () => expect(swift("watch-widget/Glance")).toMatch(/max\(items\.count, glanceItems\(\)/));
});

describe("the watch app's looks", () => {
  it("has the phone app's icon, a fork's too", async () => {
    const make = (icon: string) => { const m = { exports: {} as (c: object) => { icon?: string } }; new Function("require", "module", "__dirname", readFileSync("targets/watch/expo-target.config.js", "utf8"))(Object.assign((id: string) => (id === "node:child_process" ? { execFileSync: () => undefined } : id === "node:path" ? path : null), { resolve: (x: string) => x }), m, path.resolve("targets/watch")); return m.exports({ icon, ios: { bundleIdentifier: "x" } }).icon; };
    expect(["./assets/icon.png", "./brand/mine.png"].map((i) => path.relative(".", path.join("targets/watch", make(i) ?? "")))).toEqual(["assets/icon.png", "brand/mine.png"]);
    const png = readFileSync(JSON.parse(readFileSync("app.json", "utf8")).expo.icon);
    expect([png.readUInt32BE(16), png.readUInt32BE(20), png[25]]).toEqual([1024, 1024, 2]); // colour type 2: no transparency, which a watch icon may not have
  });
  it("a short button in a row (+1) keeps its width", () => expect(swift("watch/A2UIView")).toMatch(/case "row":[^\n]*\n[^\n]*\.fixedSize\(horizontal: k\.t == "button" && [^\n]*count < 4/));
});
