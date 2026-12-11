import { router } from "expo-router";
import { toast } from "../../renderer/ui";
import { library } from "../../utopia/device";
import { failuresOf, unhealthy } from "../../utopia/log";
import { removeApp, resetData } from "../undo";
import { t } from "../strings";
import app from "../../../apps/system/apps.utopia.json";
import type { Sys } from "./kit";

const ASK = {
  clear: (n: string) => ({ title: `Clear ${n}'s data?`, note: "Everything you added goes and it starts as new. History keeps a copy.", yes: "Clear data" }),
  remove: (n: string) => ({ title: `Remove ${n}?`, note: "The app and its data leave this device.", yes: "Remove" }),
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
        id, name: a.name, icon: a.utopia.icon ?? "", color: a.utopia.color ?? "", failing: one(unhealthy(id), { id }), 
        sub: `${unhealthy(id) ? "keeps failing · " : ""}${kb} KB`,
        clearA11y: `Clear ${a.name}'s data`, removeA11y: `Remove ${a.name}`,
        ask: one(asking?.id === id, { id, cancel: t("common.cancel"), ...ASK[asking?.kind ?? "clear"](a.name) }),
      };
    }),
  }),
  ops: {
    repair: (a) => router.push({ pathname: "/create", params: { base: String(a.id), fix: [...new Set(failuresOf(String(a.id)).map((e) => e.msg))].join("\n") } }),
    ask: (a) => void (asking = { id: String(a.id), kind: a.kind === "remove" ? "remove" : "clear" }),
    cancel: () => void (asking = null),
    yes: () => {
      const q = asking, name = q && library.get(q.id)?.name;
      asking = null;
      if (q && name) toast(q.kind === "remove" ? `Removed ${name}` : `Cleared ${name}'s data`, (q.kind === "remove" ? removeApp : resetData)(q.id));
    },
  },
};
