// The monorepo's boundaries (ADR 0038) and the thin shell's (ADR 0036), as a ratchet: what crosses today is listed with
// its reason, and anything new that crosses fails. Shrink the lists; never grow them without an ADR.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { describe, expect, it } from "vitest";

const files = (glob: string[]) => execFileSync("git", ["ls-files", ...glob], { encoding: "utf8" }).split("\n").filter(Boolean);
const imports = (f: string) => [...readFileSync(f, "utf8").matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)].map((m) => m[1]);
/** Each relative import as a repo path ("src/utopia/package"), listed when it lands in a place `bad` names. */
const crossing = (glob: string[], bad: RegExp) => files(glob).flatMap((f) => imports(f).filter((i) => i.startsWith(".")).map((i) => normalize(join(dirname(f), i))).filter((to) => bad.test(to)).map((to) => `${f} -> ${to}`));

describe("boundaries", () => {
  it("the spec package depends on nothing of the shell, apps or games", () => {
    const known = [
      // check() and the checker's helpers still live in the shell; moving them into packages/spec empties this list
      "packages/spec/bin/utopia-check.mts -> src/utopia/package",
      "packages/spec/src/format.ts -> src/a2ui", "packages/spec/src/format.ts -> src/utopia/connector", "packages/spec/src/format.ts -> src/renderer/blocks",
      "packages/spec/src/format.ts -> src/utopia/contributes", "packages/spec/src/format.ts -> src/utopia/model", "packages/spec/src/format.ts -> src/utopia/session",
      "packages/spec/src/lsp.ts -> src/utopia/package",
    ];
    expect(crossing(["packages/spec/**/*.ts", "packages/spec/**/*.mts"], /^(src|apps|games)\//)).toEqual(known);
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
      "src/app/scan.tsx": 42, // the camera frame (a hardware bridge)
    };
    const over = files(["src/app/*.tsx", "src/app/**/*.tsx"]).flatMap((f) => {
      const n = readFileSync(f, "utf8").split("\n").filter((l) => l.trim()).length;
      return n > (long[f] ?? 40) ? [`${f}: ${n} lines (limit ${long[f] ?? 40})`] : [];
    });
    expect(over).toEqual([]);
  });
});
