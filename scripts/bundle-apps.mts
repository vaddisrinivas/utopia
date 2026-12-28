// The apps brand.json's `bundle` names (starters, solo, lock) must exist in apps/. One rule for brand:check and fork-init (on the tools branch) (docs/guide/fork.md).
import { readdirSync } from "node:fs";

export type BundleApps = { starters?: string[]; solo?: string; lock?: string };

/** Error lines for every app id in the bundle that `have` doesn't hold. */
export const missingApps = (bundle: BundleApps | undefined, have: Set<string>): string[] =>
  [...(bundle?.starters ?? []), bundle?.solo, bundle?.lock].filter((x): x is string => !!x && !have.has(x)).map((x) => `bundle: no app "${x}" in apps/`);

export const appIds = (dir = "apps"): Set<string> => new Set(readdirSync(dir).filter((f) => f.endsWith(".utopia.json")).map((f) => f.replace(/\.utopia\.json$/, "")));
