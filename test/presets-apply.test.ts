// @no-shell
// Every preset still patches today's base. A base made again breaks its presets; this names the one, without building the catalog.
import { expect, it } from "vitest";
import { fullFiles, presetFiles } from "../scripts/lib/catalog";
import { expand } from "@utopia/runtime/presets";
import { check } from "@utopia/runtime/package";

const full = [...fullFiles("apps"), ...fullFiles("apps/retired"), ...fullFiles("games")];
const base = new Map(full.map((f) => [f.pkg.utopia.id, f.pkg]));
const all = ["apps/presets", "apps/retired/presets", "games/presets"].flatMap((d) => presetFiles(d));

it.each(all.map((p) => [p.id, p.preset] as const))("%s applies to its base and is a valid app", (id, preset) => {
  const app = expand(base.get(preset.extends)!, preset);
  expect(app.utopia.id).toBe(id);
  expect(check(app)).toEqual([]);
});
