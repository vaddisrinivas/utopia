import { UserError } from "@utopia/util/say";
// Runs a system app (apps/system/*.utopia.json, registered in src/shell/sys/registry.ts) as the renderer draws it (ADR 0076, ADR 0070): the shell's own screens are JSON, this is their host.
import { native } from "@utopia/device/device";
import { Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ScrollView, View } from "react-native";
import { lang, localize, nm, w } from "@utopia/core/host";
import { closeIntro, closed, introDue, markIntro, opened } from "../shell/introState";
import { listen } from "@utopia/util/changes";
import { parsePackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";
import { SYSTEM, useLoaded } from "../shell/sys/registry";
import { common, type Args, type Params } from "../shell/sys/kit";
import { isShut, onLocks } from "@utopia/sync/applock";
import { AppView } from "@utopia/core/AppView";
import { theme } from "@utopia/theme/theme";
import { Sheet, page, toast } from "@utopia/core/ui";
import { PlainText } from "@utopia/kit/catalog/basicCatalog";

const PARAMS = new WeakMap<object, Params>(); // a whole screen's route params (`/history?id=…`), per running app

/** One system app, live: its runtime re-reads /$sys after every op it runs. */
export const SysApp = (p: { id: string; params?: Params; refresh?: number }) => (useLoaded(p.id) ? <Running {...p} /> : null); // the package is fetched when first opened
function Running({ id, params, refresh }: { id: string; params?: Params; refresh?: number }) {
  const sys = SYSTEM[id], key = JSON.stringify(params ?? {}), lg = lang();
  const { runtime, self } = useMemo(() => {
    sys.reset?.(params); // a fresh visit: nothing of the last one (a picked file, an open confirm) comes back
    const self = {}; // its key in PARAMS
    const rt: AppRuntime = new AppRuntime(localize(parsePackage(sys.app, true)), undefined, {
      toast,
      sys: () => (sys.mount ? sys.mount(PARAMS.get(self)) : { ...common(), [id]: (sys.state?.(PARAMS.get(self)) ?? {}) as never }), // a system app on the capability registry reads only what it declares
      native: async (kind, args) => {
        const [, of, name] = kind.split(".");
        try {
          if (!kind.startsWith("sys.")) return await native(kind, args, "utopia");
          if (sys.run) return await sys.run(kind.slice(4), (args ?? {}) as Args, PARAMS.get(self)); // refused unless the app declares it
          const op = of === id ? sys.ops?.[name] : undefined;
          if (!op) throw new UserError(w("{kind} is not available here", { kind }));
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

/** A route that only mounts a system app: its name is the title, the route's params its params (a catch-all's segments joined by "/"). */
export function SysScreen({ id, options, start }: { id: string; options?: object; start?: boolean }) { // `start`: the column sits at the title's left edge, like Settings (default: centred)
  const p = useLocalSearchParams<Record<string, string | string[]>>(), ready = useLoaded(id);
  return (
    <ScrollView contentContainerStyle={start ? [page, { alignSelf: "flex-start" }] : page} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: ready ? nm(SYSTEM[id].app as never) : "", ...options }} />
      <SysApp id={id} params={Object.fromEntries(Object.entries(p).map(([k, v]) => [k, [v].flat().join("/")]))} />
    </ScrollView>
  );
}

/** A locked app's screen: the locked system app (apps/system/locked.utopia.json). */
export const LockedApp = ({ id }: { id: string }) => <SysApp id="locked" params={{ id }} />;
/** True while the app is locked and not open: redraws on unlock, relock and a sync's locks. */
export const useShut = (id: string) => useSyncExternalStore(onLocks, () => isShut(id), () => isShut(id));

/** The welcome (system app `intro`) in a sheet: opens once per device, when the router is `ready` (the page it opened on counts), and whenever Settings asks. */
export function Intro({ path, ready, locked }: { path: string; ready: boolean; locked: boolean }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => introDue(path, locked) && (markIntro(), setOpen(true))); // marked as soon as it shows, so closing any way counts
    return () => clearTimeout(t);
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps -- once: a later move to another page isn't a launch
  useEffect(() => {
    const show = () => setOpen(true), hide = () => setOpen(false);
    opened.add(show); closed.add(hide);
    return () => void (opened.delete(show), closed.delete(hide));
  }, []);
  return (
    <Sheet open={open} onClose={closeIntro}>
      <View style={{ width: "100%", maxWidth: 420, maxHeight: "100%", backgroundColor: theme.color.bg, borderRadius: theme.round.lg, borderWidth: 1, borderColor: theme.color.border, padding: theme.space(6) }}>
        {open ? <SysApp id="intro" /> : null}
      </View>
    </Sheet>
  );
}
