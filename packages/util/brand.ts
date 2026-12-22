// Who this build is: brand.json at the repo root, the one file a fork changes (docs/guide/fork.md). Read by app.config.ts for the
// native builds, by the web build through this import, and by scripts (pages, Mac app, release, device checks). Nothing else in
// the code names the app's ids, link scheme, domain or repo: scripts/brand-check.mts fails CI if something does.
import raw from "../../brand.json";
import { schemaUrlOf, type Brand } from "./brandErrors";

export type { Brand } from "./brandErrors";
export { brandErrors } from "./brandErrors";

export const BRAND: Brand = raw as Brand;

/** A link into this app: link("run/notes/add") → utopia://run/notes/add */
export const link = (path = "") => `${BRAND.scheme}://${path}`;
/** The GitHub page for this build's repo. */
export const repoUrl = (path = "") => `https://github.com/${BRAND.repo}${path}`;
/** The one address of the app-file schema for a spec major: what an app's `$schema` holds (./brandErrors.ts). */
export const schemaUrl = (major = "2") => schemaUrlOf(major, BRAND);
