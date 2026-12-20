import { library } from "../../../packages/device/device";
import { ops, provide, system } from "../capabilities";
import { locale } from "../strings";
import { w } from "../strings/localize";
import { lazyApp } from "./kit";
const app = lazyApp("removed");

/** `/removed`: apps removed lately (kept 30 days on this device with their data), each with Restore. */
provide("removed", "Apps removed in the last 30 days, each with when it went and a Restore label", () => ({
  items: library.trash().map((t) => ({ at: t.at, name: t.pkg.name, sub: w("Removed {when}", { when: new Date(t.at).toLocaleString(locale()) }), label: w("Restore {name}", { name: t.pkg.name }) })),
}));
ops("removed", {
  restore: ["Bring a removed app back by when it was removed; a failure comes back as a banner list", "at:number", (a) => {
    try { library.untrash(Number(a.at)); } catch (e) { return [{ msg: (e as Error).message }]; }
    return [];
  }, "array"],
  empty: ["Delete every removed app for good", "", () => library.emptyTrash()],
});
export const removed = system("removed", app);
