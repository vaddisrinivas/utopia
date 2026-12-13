import { shortcuts as list } from "../keys";
import { provide, system } from "../capabilities";
import app from "../../../apps/system/shortcuts.utopia.json";

/** Settings › Keyboard shortcuts (web and Mac only; nothing on phones). */
provide("shortcuts", "Keyboard shortcuts: key and what it does", () => ({ list: list().map(([k, what]) => ({ k, what })) }));
export const shortcuts = system("shortcuts", app);
