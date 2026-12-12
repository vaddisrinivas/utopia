// System apps (apps/system/*.utopia.json): the shell's own screens as A2UI packages, run like any app. Each reads Utopia
// at /$sys (read-only, rebuilt after every op) and changes it with {"native": "sys.<id>.<op>"}; only these packages get
// that host. A section's module (./<id>.ts) holds its state and ops; other natives go to the device as Utopia's own.
import { useEffect, useLayoutEffect, useMemo } from "react";
import { AppView } from "../../renderer/AppView";
import { PlainText } from "../../renderer/basicCatalog";
import { toast } from "../../renderer/ui";
import { native } from "../../utopia/device";
import { parsePackage } from "../../utopia/package";
import { AppRuntime } from "../../utopia/runtime";
import { listen } from "../undo";
import { lang } from "../strings";
import { localize, w } from "../strings/localize";
import { common, type Args, type Params, type Sys } from "./kit";
import { lock } from "./lock";
import { discover } from "./discover";
import { inbox } from "./inbox";
import { history } from "./history";
import { conflict, conflicts } from "./conflicts";
import { removed } from "./removed";
import { flows } from "./flows";
import { find } from "./find";
import { features } from "./features";
import { imports } from "./import";
import { appearance } from "./appearance";
import { accessibility } from "./accessibility";
import { language } from "./language";
import { shortcuts } from "./shortcuts";

import { help } from "./help";
import { data } from "./data";
import { diagnostics } from "./diagnostics";
import { sources } from "./sources";
import { ai } from "./ai";
import { connections } from "./connections";
import { home } from "./home";
import { solo } from "./solo";
import { apps } from "./apps";
import { privacy } from "./privacy";
import { backup } from "./backup";
import { storage } from "./storage";
import { devices } from "./devices";
import { sync } from "./sync";

export const SYSTEM: Record<string, Sys> = { lock, discover, inbox, history, conflicts, conflict, removed, flows, find, features, import: imports, appearance, accessibility, language, shortcuts, help, data, diagnostics, sources, ai, connections, home, solo, apps, privacy, backup, storage, devices, sync };

const PARAMS = new WeakMap<object, Params>(); // a whole screen's route params (`/history?id=…`), per running app

/** One system app, live: its runtime re-reads /$sys after every op it runs. */
export function SysApp({ id, params, refresh }: { id: string; params?: Params; refresh?: number }) {
  const sys = SYSTEM[id], key = JSON.stringify(params ?? {}), lg = lang();
  const { runtime, self } = useMemo(() => {
    sys.reset?.(); // a fresh visit: nothing of the last one (a picked file, an open confirm) comes back
    const self = {}; // its key in PARAMS
    const rt: AppRuntime = new AppRuntime(localize(parsePackage(sys.app, true)), undefined, {
      toast,
      sys: () => ({ ...common(), [id]: (sys.state?.(PARAMS.get(self)) ?? {}) as never }),
      native: async (kind, args) => {
        const [, of, name] = kind.split(".");
        try {
          if (!kind.startsWith("sys.")) return await native(kind, args, "utopia");
          const op = of === id ? sys.ops?.[name] : undefined;
          if (!op) throw new Error(w("{kind} is not available here", { kind }));
          return await op((args ?? {}) as Args, PARAMS.get(self));
        } finally {
          queueMicrotask(() => rt.relink());
        }
      },
    });
    return { runtime: rt, self };
  }, [id, sys, lg]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => void (PARAMS.set(self, JSON.parse(key) as Params), runtime.relink()), [runtime, self, key]); // before it shows, and on new params
  useEffect(() => void Promise.resolve(sys.warm?.(PARAMS.get(self))).then(() => runtime.relink()), [runtime, self, sys]);
  useEffect(() => () => sys.reset?.(), [sys]); // and on leaving
  useEffect(() => void (refresh && runtime.relink()), [runtime, refresh]); // the route says Utopia changed under it
  useEffect(() => listen(() => runtime.relink()), [runtime]); // an Undo from a toast, or a remove elsewhere, changes /$sys too
  return <PlainText.Provider value><AppView runtime={runtime} /></PlainText.Provider>; // other apps' names never render as markdown here
}

/** A Settings section that is a system app. */
export const system = (id: string) => function Section() {
  return <SysApp id={id} />;
};
