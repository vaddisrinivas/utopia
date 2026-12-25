// @no-shell
// test/apps-usage.json is current and names only real apps (scripts/apps-usage.mts). Reads the repo, writes nothing.
// @ts-expect-error tsx-only script path
import { buildUsage, classify, counts, MANIFEST, render, ROOT } from "../scripts/apps-usage.mts";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("apps usage manifest", () => {
  it("classifies literals: ids, whole-corpus, and temp paths", () => {
    expect(classify(`readFileSync("apps/habits.utopia.json")`)).toEqual(["habits"]);
    expect(classify(`import x from "../apps/system/car.utopia.json"`)).toEqual(["system/car"]);
    expect(classify(`readdirSync("apps/system")`)).toBe("all");
    expect(classify("const f = `apps/${id}.utopia.json`")).toBe("all");
    expect(classify("writeFileSync(`${dir}/apps/${j.id}.utopia.json`)")).toBe("none");
    expect(classify("no apps folder here")).toBeUndefined();
  });

  it("matches the committed test/apps-usage.json", () => {
    expect(existsSync(join(ROOT, MANIFEST))).toBe(true);
    expect(readFileSync(join(ROOT, MANIFEST), "utf8")).toBe(render(buildUsage(ROOT)));
  });

  it("names only apps that exist under apps/", () => {
    const m = buildUsage(ROOT) as Record<string, unknown>;
    const missing = Object.entries(m).flatMap(([f, v]) =>
      Array.isArray(v) ? v.filter((id: string) => !existsSync(join(ROOT, "apps", `${id}.utopia.json`))).map((id: string) => `${f}:${id}`) : [],
    );
    expect(missing).toEqual([]);
    expect(counts(buildUsage(ROOT) as Record<string, "all">).all).toBeGreaterThan(0);
  });
});
