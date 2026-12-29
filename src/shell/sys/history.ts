import { moment } from "@utopia/util/say";
import { banner, lazyApp } from "./kit";
import { nm, w } from "../strings/localize";
import { router } from "expo-router";
import { counts, library } from "@utopia/device/device";
import { unlockFirst } from "@utopia/device/ownLock";
import { mayOpen } from "@utopia/net/rules";
import { rev } from "@utopia/spec/sign";
import { ops, provide, system } from "../capabilities";
const app = lazyApp("history");

/** `/history?id=…`: the last 5 versions of an app and its data, kept before something replaced them. A restore keeps what it replaces, so it can be undone here too. */
provide("history", "The route's app: its name and the versions kept before something replaced them", (p = {}) => {
  const id = p.id ?? "", pkg = library.get(id);
  return {
    name: id ? nm(pkg, id) : w("an app"),
    kept: (mayOpen(id) ? library.history(id) : []).map((k) => {
      const other = !!pkg && rev(k.pkg) !== rev(pkg), lists = counts(k.data).map(([l, n]) => `${l}: ${n}`).join(" · ");
      return { at: k.at, why: w(k.why), sub: `${moment(k.at)} · ${k.data ? lists || w("with its data") : w("without its data")}${other ? ` · ${w("{name} as it was then", { name: nm(k.pkg) })}` : ""}`, other: other ? [{ at: k.at }] : [] };
    }),
  };
});
ops("history", {
  restore: ["Restore the route's app (and its data, or only data) as it was at a kept time; a refused file comes back as a banner list", "at:number app?:boolean", async (a, p = {}) => {
    const id = p.id ?? "";
    try {
      await unlockFirst(id, () => library.restore(id, Number(a.at), !!a.app)); // an older version may have the lock off
    } catch (e) {
      return banner(e); // another publisher's file: the pin refuses it, in a banner that stays
    }
    router.back();
    router.replace({ pathname: "/app/[id]", params: { id } }); // a fresh app screen: the one under this still holds the old app and data
    return [];
  }, "array"],
});
export const history = system("history", app);
