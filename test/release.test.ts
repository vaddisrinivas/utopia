// Store-ready builds (README "Store-ready builds", docs/STORE-CHECKLIST.md): local only, signed only when the owner's values are set.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const SCRIPTS = ["scripts/release-android.sh", "scripts/release-ios.sh", "scripts/mac.sh"];
const expo = JSON.parse(readFileSync("app.json", "utf8")).expo, brand = JSON.parse(readFileSync("brand.json", "utf8")); // the ids live in brand.json (app.config.ts)

describe("release builds", () => {
  it("the scripts parse, and none uses EAS or uploads to a store", () => {
    for (const f of SCRIPTS) {
      execFileSync("sh", ["-n", f]);
      const code = readFileSync(f, "utf8").split("\n").filter((l) => !l.trimStart().startsWith("#")).join("\n");
      expect(code, f).not.toMatch(/\beas\b|altool|--upload|fastlane|publishBundle|<string>upload<\/string>/);
    }
  });

  it("signing values come from the environment and are empty by default", () => {
    const text = SCRIPTS.map((f) => readFileSync(f, "utf8")).join("\n");
    for (const v of ["ANDROID_KEYSTORE", "APPLE_TEAM_ID", "MAC_SIGN_IDENTITY", "MAC_NOTARY_PROFILE"]) expect(text).toContain(`\${${v}:-}`);
    expect(readFileSync("scripts/mac.sh", "utf8")).toMatch(/if \[ -n "\$\{MAC_SIGN_IDENTITY:-\}" \]; then[\s\S]*notarytool submit/); // notarising only under a signing identity
    expect(readFileSync(".gitignore", "utf8")).toMatch(/^\*\.jks$/m);
  });

  it("the ids, build numbers and privacy manifest stores ask for", () => {
    expect(brand.id).toMatch(/^[a-z]\w*(\.[a-z]\w*)+$/); // iOS bundle id and Android package both
    expect(expo.ios.bundleIdentifier ?? expo.android.package).toBeUndefined(); // only brand.json names them
    expect(expo.ios.buildNumber).toMatch(/^\d+$/);
    expect(Number.isInteger(expo.android.versionCode)).toBe(true);
    expect(expo.ios.privacyManifests.NSPrivacyTracking).toBe(false);
    for (const t of expo.ios.privacyManifests.NSPrivacyAccessedAPITypes) expect(t.NSPrivacyAccessedAPITypeReasons.length).toBeGreaterThan(0);
  });
});
