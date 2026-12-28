import { UserError } from "@utopia/util/say";
// Runs a system app (apps/system/*.utopia.json, registered in src/shell/sys/registry.ts) as the renderer draws it (ADR 0076, ADR 0070): the shell's own screens are JSON, this is their host.
import { library, native } from "@utopia/device/device";
import { router, Stack, useLocalSearchParams, useNavigation, usePathname } from "expo-router";
import { useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { Keyboard, ScrollView, View } from "react-native";
import { lang, localize, nm, w } from "@utopia/core/host";
import { closeIntro, closed, introDue, markIntro, opened } from "../shell/introState";
import { isTV } from "@utopia/util/tv";
import { listen } from "@utopia/util/changes";
import { Above } from "./Above";
import { useRail, useTabs } from "./bars";
import { parsePackage } from "@utopia/runtime/package";
import { AppRuntime } from "@utopia/runtime/runtime";
import { SYSTEM, useLoaded } from "../shell/sys/registry";
import { common, type Args, type Params } from "../shell/sys/kit";
import { onLocks, sealedShut } from "@utopia/sync/applock";
import { AppView } from "@utopia/core/AppView";
import { theme } from "@utopia/theme/theme";
import { Btn, Sheet, page, toast } from "@utopia/core/ui";
import type { Cover } from "@utopia/native/useCover";
import { Covered, PlainText } from "@utopia/kit/catalog/basicCatalog";

const PARAMS = new WeakMap<object, Params>(); // a whole screen's route params (`/history?id=…`), per running app

/** One system app, live: its runtime re-reads /$sys after every op it runs. */
export const SysApp = (p: { id: string; params?: Params; refresh?: number }) => {
  if (!useLoaded(p.id)) return null; // the package is fetched when first opened
  const run = <Running {...p} />;
  // The app menu in a header (appframe with no `part`) sits in a row: an app view's flexGrow would take the title's room there, so this box keeps it to its buttons, and to their height: the closed sheet under them took a gap, which pushed the dots up in the bar.
  return p.id === "appframe" && !p.params?.part ? <View style={{ flexGrow: 0, flexShrink: 0, height: theme.minTarget }}>{run}</View> : run;
};
function Running({ id, params, refresh }: { id: string; params?: Params; refresh?: number }) {
  const sys = SYSTEM[id], key = JSON.stringify(params ?? {}), lg = lang();
  const { runtime, self } = useMemo(() => {
    sys.reset?.(params ?? {}); // a fresh visit: nothing of the last one (a picked file, an open confirm) comes back
    const self = {}; // its key in PARAMS
    PARAMS.set(self, params ?? {}); // known before the first drawing, or the bottom bar starts as the sidebar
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
  useEffect(() => library.onChange((c) => void (c.why === "sync" || (c.why === "list" && c.id === PARAMS.get(self)?.id) ? queueMicrotask(() => runtime.relink()) : 0)), [runtime, self]); // the app it is about arrived again: show what is there now, as Allow counts only for that
  return <PlainText.Provider value><AppView runtime={runtime} /></PlainText.Provider>; // other apps' names never render as markdown here
}

const asParams = (p: Record<string, string | string[]>) => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, [v].flat().join("/")]));

/** A Settings section that is a system app; the page's query is its params (`/settings/storage?join=1`). */
export const system = (id: string) => function Section() {
  const { id: _section, ...query } = useLocalSearchParams<Record<string, string | string[]>>();
  return <SysApp id={id} params={asParams(query)} />;
};

/** A route that only mounts a system app: its name is the title, the route's params its params (a catch-all's segments joined by "/"). */
export function SysScreen({ id, options, start }: { id: string; options?: object; start?: boolean }) { // `start`: the column sits at the title's left edge, like Settings (default: centred)
  const p = useLocalSearchParams<Record<string, string | string[]>>(), ready = useLoaded(id), path = usePathname();
  const rail = useRail(path), tabs = useTabs(path), back = useNavigation().canGoBack(), bare = (rail || tabs) && !back; // nothing left of the title: it starts where the page does (the header's own inset is narrower)
  return (
    <ScrollView contentContainerStyle={start ? [page, { alignSelf: "flex-start" }] : page} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: ready ? nm(SYSTEM[id].app as never) : "", ...(bare && { headerTitleContainerStyle: { marginHorizontal: page.padding } }), ...options }} />
      <SysApp id={id} params={asParams(p)} />
    </ScrollView>
  );
}

/** A locked app's screen: the locked system app (apps/system/locked.utopia.json); `tap`: it waits for Unlock instead of asking by itself. */
export const LockedApp = ({ id, tap }: { id: string; tap?: boolean }) => <SysApp id="locked" params={{ id, ...(tap && { tap: "1" }) }} />;
/** An open app under its lock's cover: still mounted, with what was typed; hidden once it asks for the check, its dialogs closed at once. */
export const UnderLock = ({ cover, children }: { cover: Cover; children: ReactNode }) => <Covered.Provider value={!!cover}><View style={cover && cover !== "blank" ? { display: "none" } : { flexGrow: 1 }}>{children}</View></Covered.Provider>;
const leave = () => (router.canGoBack() ? router.back() : router.replace("/"));
/** The cover itself, above whatever the app left open: blank for the app switcher's picture, else the lock screen with a way out (it lies over the bar's Back too). */
export const LockCover = ({ id, cover }: { id: string; cover: Cover }) => {
  useEffect(() => void (cover && Keyboard.dismiss()), [cover]);
  return cover && (
    <Above leave={leave}><View style={{ flex: 1, backgroundColor: theme.color.bg, justifyContent: "center", alignItems: "center", gap: theme.space(3), paddingHorizontal: theme.space(5), paddingVertical: theme.space(16) /* clear of the notch and the home bar */ }}>{cover !== "blank" ? <><View style={{ flexShrink: 1 }}><LockedApp id={id} tap={cover === "tap"} /></View><Btn label={w("Not now")} kind="ghost" onPress={leave} /></> : null}</View></Above>
  );
};
/** A lock turned on in this tab is told by applock.ts; one from another tab or a sync arrives as a sync. */
const onShut = (f: () => void) => { const offs = [onLocks(f), library.onSynced(f)]; return () => offs.forEach((off) => off()); };
/** True while the app is locked and not open: redraws on unlock, relock and a sync's locks. */
export const useShut = (id: string) => useSyncExternalStore(onShut, () => sealedShut(id), () => sealedShut(id));

/** The welcome (system app `intro`) in a sheet: opens once per device, when the router is `ready` (the page it opened on counts), and whenever Settings asks. */
export function Intro({ path, ready, locked }: { path: string; ready: boolean; locked: boolean }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => introDue(path, locked) && !library.syncConfig() && setOpen(true)); // answered only by a button (sys/intro.ts): a reload or a new language shows it again
    return () => clearTimeout(t);
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps -- once: a later move to another page isn't a launch
  useEffect(() => {
    const show = () => setOpen(true), hide = () => setOpen(false);
    opened.add(show); closed.add(hide);
    return () => void (opened.delete(show), closed.delete(hide));
  }, []);
  return (
    <Sheet open={open} onClose={() => { if (isTV()) markIntro(); closeIntro(); }}>{/* a remote's Back is meant; a tap beside the sheet may not be */}
      <View style={{ width: "100%", maxWidth: 420, maxHeight: "100%", backgroundColor: theme.color.bg, borderRadius: theme.round.lg, borderWidth: 1, borderColor: theme.color.border, padding: theme.space(6) }}>
        {open ? <SysApp id="intro" /> : null}
      </View>
    </Sheet>
  );
}
