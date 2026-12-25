// The shared setup hook loads the whole shell only for test files that can reach it (test/setup/shellNeed.ts).
import { describe, expect, it } from "vitest";
import { needsShell, reachesShell } from "./setup/shellNeed";

const line = (from: string) => `import x from "${from}";`;
describe("which test files load the shell", () => {
  it("skips a file that imports no app code, only leaf packages, or says it draws nothing", () => {
    for (const s of [line("node:fs"), line("@utopia/util/time"), line("../packages/spec/src/migrate"), `// @no-shell\n${line("@utopia/device/device")}`]) expect(needsShell(s), s).toBe(false);
  });
  it("loads it for app code, a helper of the test's own, a mock or a dynamic import", () => {
    for (const s of [line("@utopia/device/device"), line("../src/shell/host"), line("./support/apps"), 'vi.mock("@utopia/runner/headless");', 'await import("../scripts/devkit.mts")']) expect(needsShell(s), s).toBe(true);
  });
  it("loads it only when something imported, however far down, uses the host or a system app's package", () => {
    const here = import.meta.dirname;
    expect(reachesShell(`${here}/familyShell.test.tsx`)).toBe(true);
    for (const f of ["core-allow", "search"]) expect(reachesShell(`${here}/${f}.test.ts`), f).toBe(false);
  });
});
