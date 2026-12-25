// @no-shell
import { describe, expect, it } from "vitest";
import { lint, validatePackage } from "@utopia/runtime/package";
import { readFileSync, readdirSync } from "node:fs";

// ADR 0106 item E: a key no renderer reads is warned with the nearest real one.
const base = JSON.parse(readFileSync("apps/notes.utopia.json", "utf8"));
const withButton = (extra: Record<string, unknown>) => {
  const app = structuredClone(base);
  const create = app.messages.find((m: Record<string, unknown>) => "createSurface" in m).createSurface;
  create.components.push({ id: "zt", component: "Text", text: "x" }, { id: "zz", component: "Button", child: "zt", ...extra });
  return validatePackage(app, { lint: true }).warnings.filter((w) => w.includes("unknown key"));
};

describe("lint: unknown component props", () => {
  it("warns on checks and says @checks", () => {
    const w = withButton({ checks: [] });
    expect(w).toHaveLength(1);
    expect(w[0]).toContain('Button zz: unknown key "checks"');
    expect(w[0]).toContain("did you mean @checks?");
  });
  it("names the nearest real prop for a typo", () => {
    expect(withButton({ varient: "primary" })[0]).toContain("did you mean variant?");
  });
  it("is quiet for real props and the keys every component takes", () => {
    expect(withButton({ variant: "primary", weight: 1, "@checks": [] })).toEqual([]);
  });
  it("shipped apps hold only the dead keys already found (score, vis)", () => {
    const hits: string[] = [];
    for (const f of readdirSync("apps").filter((n) => n.endsWith(".utopia.json"))) {
      const v = validatePackage(JSON.parse(readFileSync(`apps/${f}`, "utf8")), { lint: true });
      if (v.pkg) hits.push(...lint(v.pkg).filter((w) => w.includes("ignored;") && w.includes("unknown key")).map((w) => `${f}: ${w}`));
    }
    expect(hits.filter((h) => !/"(score|vis)"/.test(h))).toEqual([]);
  });
});
