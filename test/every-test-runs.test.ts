// Every test file belongs to a run: vitest's own list (vitest.config.mts), its LONG list where ci.yml has the job that runs just those, or the browser gates (test/e2e-gates.test.ts).
// What no run takes stands in OUTSIDE with its reason.
import { readdirSync, readFileSync } from "node:fs";
import { matchesGlob } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error a config file, not in tsconfig's import paths
import config, { LONG } from "../vitest.config.mts";

const OUTSIDE: Record<string, string> = {
  "modules/utopia-nearby/android/src/test/java/expo/modules/utopianearby/TagNameTest.kt": "needs Gradle and the Android SDK: no gate runs it",
  "modules/utopia-voice/android/src/test/java/expo/modules/utopiavoice/CarRowsTest.kt": "needs Gradle and the Android SDK: no gate runs it",
  "modules/utopia-voice/android/src/test/java/expo/modules/utopiavoice/StartTest.kt": "needs Gradle and the Android SDK: no gate runs it",
  "modules/utopia-watch/android/src/test/java/expo/modules/utopiawatch/LetterBoxTest.kt": "needs Gradle and the Android SDK: no gate runs it",
  "plugins/wear/src/test/java/dev/utopia/wear/KeptTest.kt": "needs Gradle and the Android SDK, by hand in a prebuilt android/: ./gradlew :wear:testDebugUnitTest; no gate runs it",
};
type Project = { test: { include: string[]; exclude?: string[] } };
const projects = (config as unknown as { test: { projects: Project[] } }).test.projects.map((p) => p.test);
const skip = /(^|\/)(node_modules|vendor|build|dist|\.[^/]+)$/;
const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => { const p = `${dir}/${e.name}`; return e.isDirectory() ? (skip.test(p) && !/^games\/[^/]+$/.test(p) ? [] : walk(p)) : [p]; });
const files = ["test", "games", "src", "packages", "modules", "scripts", "desktop", "plugins"].flatMap(walk);
const isTest = (f: string) => /[._](test|spec)\.[cm]?[jt]sx?$|Tests?\.(kt|java|swift)$/.test(f);
// ci.yml sets UTOPIA_LONG=skip for the shards and coverage, which takes LONG out of the projects: the `only` job is then their run.
const longJob = /UTOPIA_LONG: only\b/.test(readFileSync(".github/workflows/ci.yml", "utf8"));
const runs = (f: string) => (longJob && (LONG as string[]).includes(f)) || projects.some((p) => p.include.some((g) => matchesGlob(f, g)) && !(p.exclude ?? []).some((g) => matchesGlob(f, g)));
const browser = (f: string) => /^test\/e2e\/[^/]+\.spec\.ts$/.test(f);

describe("every test file belongs to a run", () => {
  const tests = files.filter(isTest);
  it("finds the tests", () => expect(tests.length).toBeGreaterThan(500));
  it("vitest or a browser gate takes it, or OUTSIDE says why not", () => expect(tests.filter((f) => !runs(f) && !browser(f) && !OUTSIDE[f])).toEqual([]));
  it("LONG names no file that is gone", () => expect((LONG as string[]).filter((f) => !tests.includes(f))).toEqual([]));
  it("OUTSIDE names no file that is gone or that runs", () => expect(Object.keys(OUTSIDE).filter((f) => !tests.includes(f) || runs(f))).toEqual([]));
  it("a file ci.yml leaves out with --exclude is run by name in another step", () => {
    const ci = readFileSync(".github/workflows/ci.yml", "utf8"), out = [...ci.matchAll(/--exclude (\S+)/g)].map((m) => m[1]!);
    expect(out.length).toBeGreaterThan(0);
    expect(out.filter((f) => !tests.includes(f) || !ci.includes(`npx vitest run ${f}`))).toEqual([]);
  });
  it("coverage shards skip the floors only because one job checks them on every shard's blob", () => {
    const ci = readFileSync(".github/workflows/ci.yml", "utf8"), n = Number(/--shard="\$SHARD\/(\d+)" --reporter=default --reporter=blob/.exec(ci)?.[1]);
    expect(ci).toContain(`shard: [${Array.from({ length: n }, (_, i) => i + 1).join(", ")}]`);
    expect(ci).toContain(`-eq ${n} # a lost blob`);
    expect(ci).toMatch(/run: npm run test:coverage -- --merge-reports\n/);
    expect(ci).toMatch(/needs: \[pin, .*\bcoverage-floors\b/);
  });
  it("every browser spec has a playwright project", () => {
    const pw = readFileSync("playwright.config.ts", "utf8");
    expect(tests.filter(browser).map((f) => f.slice(9, -8)).filter((s) => !pw.includes(`"${s}"`) && !pw.includes(`${s}.spec`) && !pw.includes(`${s}\\.spec`))).toEqual([]);
  });
});
