// Store-ready builds (README "Store-ready builds", docs/STORE-CHECKLIST.md): local only, signed only when the owner's values are set.
import { execFileSync, spawnSync } from "node:child_process";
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

describe("supply chain settings", () => {
  it("Renovate never automerges GitHub Actions updates (a last rule that wins), and keeps the digest pinning", () => {
    const cfg = JSON.parse(readFileSync("renovate.json", "utf8")), rules = cfg.packageRules as { matchManagers?: string[]; automerge?: boolean }[];
    expect(rules.at(-1)).toMatchObject({ matchManagers: ["github-actions"], automerge: false });
    expect(cfg.extends).toContain("helpers:pinGitHubActionDigests");
  });
});

describe("release signing", () => {
  const gradle = ["signingConfigs {", "}", "buildTypes {", "  debug {", "    signingConfig signingConfigs.debug", "  }", "  release {", "    // Caution!", "    signingConfig signingConfigs.debug", "  }", "}"].join("\n");
  it("the app config plugin leaves the release build type without the debug key, debug keeps it", async () => {
    const { unsignRelease } = (await import("../plugins/gradle.js")).default as unknown as { unsignRelease: (s: string) => string };
    const out = unsignRelease(gradle);
    expect(out).toMatch(/debug \{\s+signingConfig signingConfigs\.debug/);
    expect(out).toMatch(/release \{[^}]*signingConfigs\.release : null/);
    expect(out).toMatch(/signingConfigs \{\s+if \(System\.getenv\("ANDROID_KEYSTORE"\)\)/);
    expect(out.match(/signingConfigs\.debug/g)).toHaveLength(1);
  });
  it("the Android script and CI job refuse to build a release without the upload key", () => {
    expect(spawnSync("sh", ["scripts/release-android.sh"], { env: { ...process.env, ANDROID_KEYSTORE: "" }, encoding: "utf8" })).toMatchObject({ status: 1 });
    const wf = readFileSync(".github/workflows/release.yml", "utf8");
    expect(wf).toMatch(/\[ -z "\$KS" \][\s\S]*exit 1/);
    expect(wf).not.toMatch(/debug key \(fine/);
    expect(readFileSync("plugins/wear/build.gradle", "utf8")).not.toMatch(/signingConfigs\.debug.*release/);
  });
});
