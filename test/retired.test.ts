// RT: the near-duplicate families (hearth-*, plant-*, pet-*, bike-*, gym-*) are retired to apps/retired/: out of the catalog, gallery, Workspace templates and Discover,
// but every retired id still resolves to its full file, so an installed copy (or synced data) opens with all its data (no data loss).
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { catalogApps, fullFiles, presetFiles } from "../scripts/lib/catalog";
import { expand, withPresets } from "../packages/runtime/presets";
import { check, initialData, parsePackage } from "../packages/runtime/package";
import { AppRuntime } from "../packages/runtime/runtime";
import * as web from "../packages/device/bundled.web";

const FLAGSHIP = ["hearth-birthday-party", "plant-watering", "pet-vet-visits", "bike-ride-recorder", "gym-lift-log"]; // one per family, kept in the catalog
const FAMILY = /^(hearth|plant|pet|bike|gym)-(?!ar$)/; // plant-ar is a newer, unrelated AR app (EV6), not part of the retired plant-* family
const gone = fullFiles("apps/retired"), presets = presetFiles("apps/retired/presets");
const resolved = withPresets([...fullFiles("apps"), ...gone].map((f) => f.pkg), presets.map((p) => p.preset)).filter((p) => gone.some((g) => g.id === p.utopia.id) || presets.some((s) => s.id === p.utopia.id));
const ids = resolved.map((p) => p.utopia.id).sort();
const rd = (f: string) => JSON.parse(readFileSync(f, "utf8"));

describe("retired app families", () => {
  it("retires 126 apps and 5 presets, keeps one flagship per family", () => {
    expect(gone.length).toBe(126);
    expect(presets.length).toBe(5);
    expect(catalogApps().map((a) => a.utopia.id).filter((i) => FAMILY.test(i)).sort()).toEqual([...FLAGSHIP].sort());
    expect(catalogApps().length).toBe(readdirSync("apps").filter((f) => f.endsWith(".utopia.json")).length + 8); // every app file + the 8 presets left (derived: showcase apps add files)
  });
  it("no retired id is in the catalog, the templates or their aliases", () => {
    const cat = new Set(catalogApps().map((a) => a.utopia.id)), al = rd("templates/workspace/aliases.json"), idx = rd("templates/workspace/index.json");
    for (const id of ids) {
      expect(cat.has(id), `${id} listed`).toBe(false);
      expect(id in al || id in idx.kept, `${id} in templates`).toBe(false);
      expect(existsSync(`apps/${id}.utopia.json`), `${id} still in apps/`).toBe(false);
    }
  });
  it("every retired id resolves to a valid app and opens with its saved lists", () => {
    expect(ids.length).toBe(131);
    for (const pkg of resolved) {
      expect(check(pkg), pkg.utopia.id).toEqual([]);
      const data = initialData(parsePackage(pkg)), rt = new AppRuntime(parsePackage(pkg), undefined, {});
      for (const k of Object.keys(data)) expect(Object.keys(rt.data as object), `${pkg.utopia.id}: ${k}`).toContain(k);
    }
  });
  it("retired presets still expand to exactly the file they replaced", () => {
    const orig = rd("test/fixtures/preset-originals.retired.json"), all = [...fullFiles("apps"), ...gone];
    for (const { id, preset } of presets) expect(createHash("sha256").update(JSON.stringify({ ...expand(all.find((f) => f.id === preset.extends)!.pkg, preset), $schema: undefined })).digest("hex"), id).toBe(orig[id]);
  });
  it("the web build fetches a retired app where a listed one would be", () => {
    expect(web.retiredApp("hearth-gas-meter")?.url).toMatch(/\/catalog\/apps\/hearth-gas-meter\.utopia\.json$/);
    expect(web.retiredApp("../x")).toBeUndefined();
  });
});
