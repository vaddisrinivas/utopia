import { router } from "expo-router";
import { tell } from "../undo";
import app from "../../../apps/system/solo.utopia.json";
import { addToLauncher, library } from "../../utopia/device";
import { lockedApp } from "../../utopia/lock";
import { isChild, setChild, showAsOne, soloApp, stopSolo } from "../../utopia/solo";
import { apps, seeded, type Sys } from "./kit";

import { w } from "../strings/localize";
const pkg = (id: unknown) => { const p = library.get(String(id ?? "")); if (!p) throw new Error(w("Choose an app first")); return p; };

/** Settings › Show as one app (solo.ts): Utopia opens straight into one app and wears it; and apps of their own on the device's launcher (T12). */
export const solo: Sys = {
  get app() { return seeded(app, { pick: soloApp() ?? "" }); }, // the picker starts on the app shown now
  state: () => {
    const all = apps(), now = soloApp();
    return {
      now: now ?? "",
      current: all.filter((a) => a.id === now),
      locked: lockedApp() ? [{}] : [],
      apps: all.map((a) => ({ ...a, mark: isChild(a.id) ? "✓" : "+" })),
      children: all.filter((a) => isChild(a.id)),
    };
  },
  ops: {
    show: (a) => { const p = pkg(a.app); showAsOne(p); router.canDismiss() && router.dismissAll(); router.replace(`/app/${p.utopia.id}` as never); },
    stop: () => (stopSolo(), tell()),
    child: (a) => setChild(String(a.app), !isChild(String(a.app))),
    /** What adding it did, or the steps to do it by hand, as a list of one for the app to show. */
    add: async (a) => { const l = await addToLauncher(pkg(a.app)); return [{ title: l.title, steps: (l.steps ?? []).map((text) => ({ text })) }]; },
  },
};
