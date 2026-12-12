import { router } from "expo-router";
import { toast } from "../../renderer/ui";
import { library } from "../../utopia/device";
import { failuresOf, unhealthy } from "../../utopia/log";
import { removeApp, resetData } from "../undo";
import { t } from "../strings";
import app from "../../../apps/system/apps.utopia.json";
import type { Sys } from "./kit";

import { w, nm } from "../strings/localize";
const ASK = {
  clear: (n: string) => ({ title: w("Clear {n}'s data?", { n }), note: w("Everything you added goes and it starts as new. History keeps a copy."), yes: w("Clear data") }),
  remove: (n: string) => ({ title: w("Remove {n}?", { n }), note: w("The app and its data leave this device."), yes: w("Remove") }),
};
let asking: { id: string; kind: keyof typeof ASK } | null = null; // the clear or remove waiting on yes, shown under its app

const one = <T>(on: unknown, x: T) => (on ? [x] : []);
/** Settings › Apps: every installed app, how much it keeps, repair, clear or remove (each clear or remove asks first, then offers Undo). What it may use is under Privacy. */
export const apps: Sys = {
  app,
  reset: () => void (asking = null),
  state: () => ({
    empty: one(!library.all().length, {}),
    list: library.all().map((a) => {
      const id = a.utopia.id, kb = Math.ceil(JSON.stringify(library.data(id) ?? {}).length / 1024);
      return {
        id, name: nm(a), icon: a.utopia.icon ?? "", color: a.utopia.color ?? "", failing: one(unhealthy(id), { id }), 
        sub: `${unhealthy(id) ? "keeps failing · " : ""}${kb} KB`,
        clearA11y: w("Clear {name}'s data", { name: nm(a) }), removeA11y: w("Remove {name}", { name: nm(a) }),
        ask: one(asking?.id === id, { id, cancel: t("common.cancel"), ...ASK[asking?.kind ?? "clear"](nm(a)) }),
      };
    }),
  }),
  ops: {
    repair: (a) => router.push({ pathname: "/create", params: { base: String(a.id), fix: [...new Set(failuresOf(String(a.id)).map((e) => e.msg))].join("\n") } }),
    ask: (a) => void (asking = { id: String(a.id), kind: a.kind === "remove" ? "remove" : "clear" }),
    cancel: () => void (asking = null),
    yes: () => {
      const q = asking, name = q && nm(library.get(q.id));
      asking = null;
      if (q && name) toast(q.kind === "remove" ? w("Removed {name}", { name }) : w("Cleared {name}'s data", { name }), (q.kind === "remove" ? removeApp : resetData)(q.id));
    },
  },
};
