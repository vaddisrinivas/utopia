import { banner } from "./kit";
import { nm, w } from "../strings/localize";
import { router } from "expo-router";
import { counts, library } from "../../../packages/device/device";
import { rev } from "../../../packages/sync/sign";
import app from "../../../apps/system/history.utopia.json";
import { ops, provide, system } from "../capabilities";
import { locale } from "../strings";

/** `/history?id=…`: the last 5 versions of an app and its data, kept before something replaced them. A restore keeps what it replaces, so it can be undone here too. */
provide("history", "The route's app: its name and the versions kept before something replaced them", (p = {}) => {
  const id = p.id ?? "", pkg = library.get(id);
  return {
    name: id ? nm(pkg, id) : w("an app"),
    kept: library.history(id).map((k) => {
      const other = !!pkg && rev(k.pkg) !== rev(pkg), lists = counts(k.data).map(([l, n]) => `${l}: ${n}`).join(" · ");
      return { at: k.at, why: k.why, sub: `${new Date(k.at).toLocaleString(locale())} · ${k.data ? lists || "data" : "no data"}${other ? ` · ${nm(k.pkg)} as it was then` : ""}`, other: other ? [{ at: k.at }] : [] };
    }),
  };
});
ops("history", {
  restore: ["Restore the route's app (and its data, or only data) as it was at a kept time; a refused file comes back as a banner list", "at:number app?:boolean", (a, p = {}) => {
    const id = p.id ?? "";
    try {
      library.restore(id, Number(a.at), !!a.app);
    } catch (e) {
      return banner(e); // another publisher's file: the pin refuses it, in a banner that stays
    }
    router.back();
    router.replace({ pathname: "/app/[id]", params: { id } }); // a fresh app screen: the one under this still holds the old app and data
    return [];
  }, "array"],
});
export const history = system("history", app);
