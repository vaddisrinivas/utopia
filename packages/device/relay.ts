import { defaultRelay } from "./bundle";
import { library } from "./device";

/** The relay a game's rooms and live play go through: the person's own, else the build's default. */
export const relay = () => { const r = library.syncConfig()?.relay ?? ""; return /^https?:\/\//.test(r) ? r : /^https?:\/\//.test(defaultRelay()) ? defaultRelay() : ""; };
