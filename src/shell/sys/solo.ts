import { tell } from "../undo";
import app from "../../../apps/system/solo.utopia.json";
import { addToLauncher, library } from "../../../packages/device/device";
import { lockedApp } from "../../../packages/device/lock";
import { isChild, setChild, showAsOne, soloApp, stopSolo } from "../../../packages/device/solo";
import { apps } from "./kit";
import { ops, provide, system } from "../capabilities";
import { reset } from "./nav";

import { w } from "../strings/localize";
const pkg = (id: unknown) => { const p = library.get(String(id ?? "")); if (!p) throw new Error(w("Choose an app first")); return p; };

/** Settings › Show as one app (solo.ts): Utopia opens straight into one app and wears it; and apps of their own on the device's launcher (T12). */
provide("solo", "The app Utopia is shown as now, whether a lock is on, and which apps have a launcher icon of their own", () => {
  const all = apps(), now = soloApp();
  return {
    now: now ?? "",
    current: all.filter((a) => a.id === now),
    locked: lockedApp() ? [{}] : [],
    apps: all.map((a) => ({ ...a, mark: isChild(a.id) ? "✓" : "+" })),
    children: all.filter((a) => isChild(a.id)),
  };
});
ops("solo", {
  show: ["Show Utopia as one app: it opens straight into it", "app:string", (a) => { const p = pkg(a.app); showAsOne(p); reset(`/app/${p.utopia.id}`); }],
  stop: ["Stop showing Utopia as one app", "", () => (stopSolo(), tell())],
  child: ["Give an app a launcher icon of its own, or take it away", "app:string", (a) => setChild(String(a.app), !isChild(String(a.app)))],
  add: ["Add an app to the device's launcher; returns what it did or the steps to do it by hand, as a list of one", "app:string", async (a) => { const l = await addToLauncher(pkg(a.app)); return [{ title: l.title, steps: (l.steps ?? []).map((text) => ({ text })) }]; }, "array"],
});
export const solo = system("solo", app, () => ({ pick: soloApp() ?? "" })); // the picker starts on the app shown now
