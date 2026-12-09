// What a fork ships with (brand.json "bundle", docs/guide/fork.md): applied once, at first run, then it's the user's to change.
import { BRAND } from "../brand";
import { STARTERS } from "./starters";

const b = BRAND.bundle ?? {};

/** Left out of this build: "create", "chat" or "discover". */
export const hidden = (what: "create" | "chat" | "discover") => !!b.hide?.includes(what);
/** The route a hidden feature lives at, so the shell can send it home. */
export const hiddenRoute = (path: string) => (["create", "chat", "discover"] as const).some((w) => hidden(w) && (path === `/${w}` || path.startsWith(`/${w}/`)));
/** The relay Settings fills in when sync is off. */
export const defaultRelay = () => b.relay ?? "";

/** The starter apps a first run installs: the brand's list, else Utopia's own. */
export const starterIds = () => b.starters ?? STARTERS.map((p) => p.utopia.id);
