// AGREE1: the checker, the installer and the renderer agree on what a valid app is; every disagreement is explained (scripts/agree.mts).
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { utopiaRendererCatalog } from "@utopia/core/utopiaCatalog";
import { utopiaCatalogSpec } from "@utopia/runtime/package";

const apps = () => execFileSync("git", ["ls-files", "apps"], { encoding: "utf8" }).split("\n").filter((f) => f.endsWith(".utopia.json"));
const typesOf = (o: unknown, out = new Set<string>()): Set<string> => {
  if (Array.isArray(o)) o.forEach((x) => typesOf(x, out));
  else if (o && typeof o === "object") { const r = o as Record<string, unknown>; if (typeof r.component === "string") out.add(r.component); Object.values(r).forEach((x) => typesOf(x, out)); }
  return out;
};

describe("checker, installer and renderer agree", () => {
  it("scripts/agree.mts exits 0: no committed app is refused by check() or differs from the schema for an unexplained reason", () => {
    expect(() => execFileSync("npx", ["tsx", "scripts/agree.mts"], { encoding: "utf8", stdio: "pipe" })).not.toThrow();
  }, 120_000);
  it("every component an app draws and check() accepts has a renderer", () => {
    const drawn = new Set(apps().flatMap((f) => [...typesOf(JSON.parse(readFileSync(f, "utf8")))]));
    // AppView adds its own renderers on top of the catalog (`OWN = { ...utopiaRendererCatalog.components, AppPreview, GridLayout, ... }`): read them from there
    const own = new Set(/components: \{ \.\.\.utopiaRendererCatalog\.components, ([^}]*?)(?:Embed:|\}\s*\})/.exec(readFileSync("packages/core/AppView.tsx", "utf8"))?.[1].match(/\b[A-Z]\w+/g) ?? []);
    const missing = [...drawn].filter((t) => utopiaCatalogSpec.components.has(t) && !(t in utopiaRendererCatalog.components) && !own.has(t));
    expect(missing).toEqual([]);
  });
});
