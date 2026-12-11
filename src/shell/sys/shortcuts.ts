import { shortcuts as list } from "../keys";
import app from "../../../apps/system/shortcuts.utopia.json";
import type { Sys } from "./kit";

/** Settings › Keyboard shortcuts (web and Mac only; nothing on phones). */
export const shortcuts: Sys = { app, state: () => ({ list: list().map(([k, what]) => ({ k, what })) }) };
