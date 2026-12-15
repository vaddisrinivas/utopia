// What a fork ships with (brand.json "bundle", docs/guide/fork.md): applied once, at first run, then it's the user's to change.
import { BRAND } from "../../src/brand";
import { STARTERS } from "./starters";
import slim from "../../packages/profiles/slim.json";

const b = BRAND.bundle ?? {};

/** Shell profiles (packages/profiles/*.json): a named list of what the shell leaves out, so a "slim shell" is configuration. No profile = everything. */
export const PROFILES: Record<string, { hide: string[] }> = { slim };
/** What this build leaves out: brand.json `bundle.hide` plus its `bundle.profile`. Entries: "create", "chat", "discover", "settings/<section>", "home/<part>" or a route like "/find". Settings, the home screen and the help pages can't be left out. */
const gone = [...(b.hide ?? []), ...(PROFILES[b.profile ?? ""]?.hide ?? [])];
export const hidden = (what: string) => gone.includes(what);
/** The route a hidden feature lives at, so the shell can send it home. */
const routes = gone.flatMap((w) => (w.startsWith("/") ? [w] : ["create", "chat", "discover"].includes(w) ? [`/${w}`] : []));
export const hiddenRoute = (path: string) => !/^\/(settings|docs)?(\/|$)/.test(path) && routes.some((r) => path === r || path.startsWith(`${r}/`));
/** The relay Settings fills in when sync is off. */
export const defaultRelay = () => b.relay ?? "";

/** The starter apps a first run installs: the brand's list, else Utopia's own. */
export const starterIds = () => b.starters ?? STARTERS.map((p) => p.utopia.id);
