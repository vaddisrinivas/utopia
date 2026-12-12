import { library } from "../../utopia/device";
import app from "../../../apps/system/removed.utopia.json";
import type { Sys } from "./kit";
import { locale } from "../strings";
import { w } from "../strings/localize";

/** `/removed`: apps removed lately (kept 30 days on this device with their data), each with Restore. */
export const removed: Sys = {
  app,
  state: () => {
    const items = library.trash().map((t) => ({ at: t.at, name: t.pkg.name, sub: w("Removed {when}", { when: new Date(t.at).toLocaleString(locale()) }), label: w("Restore {name}", { name: t.pkg.name }) }));
    return { empty: items.length ? [] : [{}], items, any: items.length ? [{}] : [] };
  },
  ops: {
    restore: (a) => {
      try { library.untrash(Number(a.at)); } catch (e) { return [{ msg: (e as Error).message }]; }
      return [];
    },
    empty: () => library.emptyTrash(),
  },
};
