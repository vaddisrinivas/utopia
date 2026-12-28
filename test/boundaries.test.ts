// The monorepo's boundaries (ADR 0038) and the thin shell's (ADR 0036), as a ratchet: what crosses today is listed with
// its reason, and anything new that crosses fails. Shrink the lists; never grow them without an ADR.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { describe, expect, it } from "vitest";

const files = (glob: string[]) => execFileSync("git", ["ls-files", ...glob], { encoding: "utf8" }).split("\n").filter(Boolean);
const imports = (f: string) => [...readFileSync(f, "utf8").matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)].map((m) => m[1]);
/** Each relative import as a repo path ("packages/runtime/package"), listed when it lands in a place `bad` names. */
const crossing = (glob: string[], bad: RegExp) => files(glob).flatMap((f) => imports(f).filter((i) => i.startsWith(".")).map((i) => normalize(join(dirname(f), i))).filter((to) => bad.test(to)).map((to) => `${f} -> ${to}`));

describe("boundaries", () => {
  it("the spec package depends on nothing of the shell, apps or games", () => {
    expect(crossing(["packages/spec/**/*.ts", "packages/spec/**/*.mts"], /^(src|apps|games)\//)).toEqual([]); // the list emptied with ADR 0098: a2ui is @utopia/a2ui, the block packs moved into spec
  });

  it("the shell bundles no app but its system apps, starters and the games catalog", () => {
    const allowed = /apps\/system\/|apps\/(habits|food|my-day|showcase|business-card|money|notes)\.utopia\.json$|games\/catalog$|eval\/apps\/tier\d\.json$|test\/parity\/replay$/; // starters work offline; eval tiers and the parity replay are dev-only (src/app/{eval,debug}.tsx)
    expect(crossing(["src/**/*.ts", "src/**/*.tsx"], /^(apps|games|eval|scripts|test)\//).filter((x) => !allowed.test(x))).toEqual([]);
  });

  it("what the debug build bundles (the parity replay) reads no Node-only script", () => {
    expect(crossing(["test/parity/replay.ts"], /^scripts\//)).toEqual([]); // scripts/ reads the disk: Metro can't bundle node:fs
  });

  it("a route only mounts an app (a bridge says why it is longer)", () => {
    const long: Record<string, number> = { // lines today: lower these as the screens become apps
      "src/app/_layout.tsx": 203, // boot, sidebar, driving lock
      "src/app/design.tsx": 73, "src/app/eval.tsx": 55, "src/app/debug.tsx": 48, // dev-only
      "src/app/app/[id]/index.tsx": 46, // the app screen: header memo and focus gate so two mounted apps never publish in turns (a lifecycle bridge)
      "src/app/scan.tsx": 42, // the camera frame (a hardware bridge)
    };
    const over = files(["src/app/*.tsx", "src/app/**/*.tsx"]).flatMap((f) => {
      const n = readFileSync(f, "utf8").split("\n").filter((l) => l.trim()).length;
      return n > (long[f] ?? 40) ? [`${f}: ${n} lines (limit ${long[f] ?? 40})`] : [];
    });
    expect(over).toEqual([]);
  });

  it("an optional part is named by nothing but the shell, and one in the list loads when it is used (ADR 0208)", () => {
    const code = files(["packages/**/*.ts", "packages/**/*.tsx", "src/**/*.ts", "src/**/*.tsx"]), to = (f: string, i: string) => (i.startsWith(".") ? normalize(join(dirname(f), i)) : i.replace(/^@utopia\//, "packages/")), home = (p: string) => /^src\/parts\/[^/]+(?=\/)/.exec(p)?.[0];
    const crossed = code.flatMap((f) => imports(f).map((i) => [f, to(f, i)])).filter(([f, t]) => /^src\/parts(\/|$)/.test(t) && !(home(f) && home(f) === home(t))).map(([f, t]) => `${f} -> ${t}`);
    expect(crossed.filter((x) => !/^src\/(shell\/|parts\/index\.ts )/.test(x))).toEqual([]); // the packages, a route and another part: never
    expect(crossed).toContain("src/shell/host.ts -> src/parts"); // without it no part is there
    const list = readFileSync("src/parts/index.ts", "utf8");
    expect([...list.matchAll(/^(?:import|export)\s[^;"']*?["'](\.[^"']*)["']/gm)].map((m) => m[1])).toEqual([]); // a part named at the top would load, and could fail, at start
  });
});
