// Cars are off unless the person asks (ADR 0035): text checks over the car layer's sources, since its Kotlin is not compiled by the tests. They show a
// guard is written, not that it runs.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const M = "modules/utopia-voice/android/src/main";
const kt = (f: string) => readFileSync(`${M}/java/expo/modules/utopiavoice/${f}.kt`, "utf8");
const manifest = readFileSync(`${M}/AndroidManifest.xml`, "utf8").replace(/<!--[\s\S]*?-->/g, "");
const tag = (name: string) => manifest.match(new RegExp(`<service[^>]*?${name}"[^>]*>`))?.[0] ?? "";

describe("cars are off until switched on", () => {
  it("ships both car services disabled", () => {
    for (const name of ["UtopiaCar", "UtopiaMedia"]) expect(tag(name), name).toContain('android:enabled="false"');
  });
  it("switches them without killing the app, and lets go of the session, player, focus and listeners when off", () => {
    const sw = kt("CarSwitch"), media = kt("CarAudio"), car = kt("Car");
    expect(sw).toContain("setComponentEnabledSetting");
    expect(sw).toContain("DONT_KILL_APP");
    expect(sw).toMatch(/UtopiaMedia\.release\(\)/);
    expect(sw).toMatch(/UtopiaCar\.release\(\)/);
    for (const x of ["Glance.off(changed)", "stop()", "session.release()", "stopSelf()"]) expect(media, x).toContain(x);
    expect(car).toContain("finishCarApp()"); // ends the session: its screen's listener and its speech focus go with it
  });
  it("posts no car notification while off", () => {
    expect(kt("CarMessages")).toMatch(/fun show\([^)]*\) \{\s*if \(!CarSwitch\.on\(ctx\)\) return/);
    expect(kt("CarMessages")).toMatch(/fun post\([^)]*\) \{[^}]*if \(!CarSwitch\.on\(ctx\)\) return/);
  });
  it("has the switch in Settings, only where the phone can do it", () => {
    expect(kt("UtopiaVoiceModule")).toContain('Function("setCars")');
    const modes = JSON.parse(readFileSync("apps/system/modes.utopia.json", "utf8")) as { utopia: { capabilities: string[] } };
    expect(modes.utopia.capabilities).toContain("modes.cars");
    expect(readFileSync("src/shell/sys/modes.ts", "utf8")).toContain("carsAllowed()");
  });
});

describe("a connected car can't crash the app or be driven by strangers", () => {
  const media = kt("CarAudio"), car = kt("Car"), places = car.slice(car.indexOf("class Places("));
  it("shows saved places as a plain list: the map list needs a distance on every row", () => {
    expect(places).not.toContain("PlaceListMapTemplate");
    expect(places).toContain("ListTemplate.Builder()");
    expect(places).toMatch(/runCatching \{ carContext\.startCarApp/);
  });
  it("never gives a row a blank title", () => {
    const rows = kt("CarGlance").slice(kt("CarGlance").indexOf("fun rows("), kt("CarGlance").indexOf("class CarApps("));
    expect(rows).toMatch(/filter \{ it\.first\.isNotBlank\(\) \}/);
    expect(rows).toContain('n.optString("label").isNotBlank()'); // buttons
  });
  it("redraws Today only when what it draws changed", () => {
    expect(car).not.toContain("main.post { invalidate() }");
    expect(car).toMatch(/if \(drawn\(Glance\.read\(carContext\)\) != last\) invalidate\(\)/);
  });
  it("lets only this app and the system's car and media hosts browse, and plays only listed tracks", () => {
    expect(media).toContain("isTrustedForMediaControl");
    expect(media).toContain("FLAG_SYSTEM");
    const play = media.slice(media.indexOf("fun play("), media.indexOf("fun stop("));
    expect(play).toMatch(/tracks\(\)\.firstOrNull \{[^}]*\} \?: return/);
    expect(play).toMatch(/runCatching \{[\s\S]*setDataSource[\s\S]*\}\.onFailure/);
  });
  it("pauses for a call and when the output goes away, and says playing only with a started player", () => {
    expect(media).toContain("AUDIOFOCUS_LOSS_TRANSIENT");
    expect(media).toContain("ACTION_AUDIO_BECOMING_NOISY");
    expect(media).toContain("if (ready) { player?.start(); state(PlaybackStateCompat.STATE_PLAYING) }"); // never before there is a prepared player
  });
  it("writes the glance in one step, and speech lets go of the audio when stopped", () => {
    expect(kt("Glance")).toContain("renameTo");
    expect(car).toMatch(/override fun onStop\(id: String\?, interrupted: Boolean\) \{ audio\.abandonAudioFocusRequest\(focus\) \}/);
  });
});

describe("CarPlay", () => {
  const car = readFileSync("plugins/car/UtopiaCarPlay.swift", "utf8");
  it("shows no information template: CarPlay ends an audio app that does", () => expect(car).not.toContain("CPInformationTemplate"));
  it("shows a new glance in the lists on screen", () => {
    expect(readFileSync("modules/utopia-voice/ios/UtopiaVoiceModule.swift", "utf8")).toMatch(/Function\("setGlance"\)[\s\S]{0,300}UtopiaGlanceChanged/);
    expect(car).toMatch(/UtopiaGlanceChanged[\s\S]*today\?\.updateSections/);
  });
});

describe("CarPlay is off until switched on", () => {
  const read = (f: string) => readFileSync(f, "utf8");
  it("offers the switch only in a build with Apple's entitlement, and draws nothing while off", () => {
    const mod = read("modules/utopia-voice/ios/UtopiaVoiceModule.swift"), car = read("plugins/car/UtopiaCarPlay.swift");
    expect(mod).toMatch(/Function\("carsOn"\)[^\n]*UtopiaCarPlayEntitled[^\n]*: nil/);
    expect(mod).toContain('Function("setCars")');
    expect(read("plugins/car.js")).toContain("UtopiaCarPlayEntitled = !!KIND");
    expect(car).toMatch(/func root\(\) -> CPTemplate \{\n[^\n]*\n\s*guard on else/);
    expect(car).toContain('UserDefaults.standard.bool(forKey: "utopia.cars")');
  });
});
