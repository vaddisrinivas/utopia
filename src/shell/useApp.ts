// The bridge under the app frame route (src/app/app/[id]): gets the app (installed, or from the built-in catalog), builds its runtime from the
// device's hardware and the app's own permissions, keeps it fresh (sync, schedules, shares), and keeps the place it was left at (resume.ts).
// What is drawn around it, the top bar's ⋯ menu included, is the `appframe` system app.
import { prepare } from "@utopia/runtime/demoData";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { BackHandler } from "react-native";
import { clearHere, setHere } from "@utopia/ai/here";
import { restoreInto, useKeepPlace } from "./useResume";
import type { Resume } from "@utopia/device/resume";
import { toast } from "@utopia/core/ui"; import { plain } from "@utopia/util/say";
import { theme } from "@utopia/theme/theme";
import { ask } from "@utopia/ai/ai";
import { loadTypes } from "@utopia/runtime/typefns";
import { smallAI } from "@utopia/ai/brain";
import { catalog, retiredApp } from "@utopia/runtime/bundled";
import { log } from "@utopia/net/log";
import { library, native } from "@utopia/device/device";
import { versionsOf } from "@utopia/device/restore";
import { people } from "@utopia/runtime/session/shared";
import { checkBudget } from "@utopia/runtime/budget";
import { run } from "@utopia/runtime/capabilities";
import { note, trace } from "@utopia/device/obs";
import { rev } from "@utopia/spec/sign";
import { asksMore, ownData } from "@utopia/runtime/package";
import { onRan } from "@utopia/runner/headless";
import { actionTargets, hookAddress, recipes, rulesYaml, targets, watchTargets } from "@utopia/runner/flows";
import { asks, asksAny, open } from "@utopia/sync/channel";
import { lockedApp } from "@utopia/device/lock";
import { onSolo, showAsOne, soloApp, tint, wantsSolo } from "@utopia/device/solo";
import { AppRuntime } from "@utopia/runtime/runtime";
import { isToolApp } from "@utopia/runtime/toolhost";
import { useShut } from "./LockedApp";
import { listen } from "@utopia/util/changes";
import { stamp } from "@utopia/runtime/appsettings";
import { lang } from "./strings";
import { localize, nm } from "./strings/localize";

const back = new WeakMap<AppRuntime, Resume | null>(); // where each runtime was picked up from

/** The app `id` on its route: what to show (`runtime`, else `shut`, `gate` or the consent screen), the top bar's options and `pick` (set when it was picked up where it was left). */
export function useApp(id: string, soloQ?: string, screen?: string) {
  const [pkg, setPkg] = useState(() => library.get(id) ?? null), [missing, setMissing] = useState(false), [tries, setTries] = useState(0), [gen, setGen] = useState(0), [tick, setTick] = useState(0);
  useEffect(() => { // not installed yet: get it from the built-in catalog; installed from it: take a newer version (your data stays)
    setMissing(false); // eslint-disable-line react-hooks/set-state-in-effect -- Try again starts the load over
    const listed = catalog().then((l) => l.find((p) => p.utopia.id === id) ?? retiredApp(id));
    if (!pkg) void listed.then((p) => p ? library.fetchApp(p) : Promise.reject())
      .then((p) => (library.install(p, undefined, true), setPkg(p))).catch(() => setMissing(true));
    else if (library.signer(id)) void listed.then((p) => p && (rev(p) !== rev(pkg) || (!!p.utopia.computed && !pkg.utopia.computed)) ? library.fetchApp(p) : undefined)
      .then((p) => p && !asksMore(pkg.utopia, p.utopia) && (library.install(p, undefined, true), setPkg(p))).catch(() => undefined); // install refuses another publisher's copy; an installed copy stored raw (no compiled `computed`, same rev) is fetched again to compile
  }, [id, tries]); // eslint-disable-line react-hooks/exhaustive-deps
  const [granted, setGranted] = useState(() => library.granted(id));
  const [locked, setLocked] = useState(lockedApp() === id), isOne = () => !lockedApp() && soloApp() === id, [one, setOne] = useState(isOne); // shown as one app (solo.ts): not a lock
  useEffect(() => { // opened from a child-app launcher icon (utopia://app/<id>?solo=1): show Utopia as this app, so it fills the screen
    if (wantsSolo(soloQ) && pkg && lockedApp() !== id) showAsOne(pkg);
  }, [soloQ, pkg, id]);
  useEffect(() => onSolo(() => setOne(isOne())), []); // eslint-disable-line react-hooks/exhaustive-deps -- its menu stops it
  useEffect(() => listen(() => (setGranted(library.granted(id)), setTries((n) => n + 1), library.get(id) && setGen((g) => g + 1))), [id]); // Allow, Try again, a reset or its Undo: start again from what is there now
  useFocusEffect(useCallback(() => (setLocked(lockedApp() === id), setOne(isOne()), setGranted(library.granted(id)), stamp(id)), [id])); // eslint-disable-line react-hooks/exhaustive-deps -- Settings may have changed them
  useEffect(() => { // the one app shown: Android's back button stays here
    if (!locked) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => true);
    return () => sub.remove();
  }, [locked]);
  useEffect(() => { if (pkg) void loadTypes(pkg).then((fresh) => fresh && setGen((g) => g + 1)); }, [pkg]); // money, date, phone and unit libraries load on demand; the app starts again once they are in
  const perms = pkg?.utopia.permissions ?? [];
  const allowed = granted || (!!pkg && isToolApp(pkg)); // built-in tools are part of Utopia: no consent screen
  const shut = useShut(id); // a locked app (applock.ts): no runtime until it opens

  const ch = useMemo(() => open(id), [id]); // every read and write of this app's screen goes through its channel handle
  const built = useMemo((): AppRuntime | Error | null => {
    if (!pkg || shut || (!allowed && (perms.length || asksAny(pkg.utopia)))) return null;
    const tool = isToolApp(pkg); // built-in tools are exempt from call budgets
    const wantsHistory = JSON.stringify(pkg).includes('"itemHistory"'); // only an app that asks gets its kept versions mounted
    let rt: AppRuntime;
    let building = true; // this memo runs while React renders: a save now (the constructor persists the filled-in and computed data) would tell other screens' listeners to setState mid-render ("Cannot update a component while rendering a different component"), so it waits for a microtask
    queueMicrotask(() => { building = false; });
    try {
    rt = new AppRuntime(localize(pkg), prepare(pkg, library.data(id)), { // seed rows are demo data: a fresh install starts empty (ADR 0077) // in the person's language: shipped common words + this device's translations
      save: (d) => (building ? queueMicrotask(() => ch.save(d)) : ch.save(d)),
      lang: lang(),
      toast: (m) => toast(plain(m)),
      failed: (kind, m) => { if (!(kind === "action" && note(id, m))) log(id, kind, m); }, // an app that turned logs on (Settings › its page) keeps the line through obs
      timed: (name, ms) => void trace(id, name, ms),
      ask: smallAI() ? (p) => {
        const no = checkBudget(id, "ask", tool);
        if (no) throw new Error(`${nm(pkg)} ${no}`);
        return ask(smallAI(p.length)!, p, id);
      } : undefined,
      linked: () => ({ ...ch.linked(), ...(wantsHistory ? { $history: versionsOf(id) } : {}), $share: people(library.sharedBase(id), library.shareOf(id)), ...(perms.includes("flows") ? { $yaml: rulesYaml(), $targets: targets(), $actions: actionTargets(), $watches: watchTargets(), $hook: hookAddress(), $recipes: recipes() } : {}) }) as never,
      native: async (kind, args) => {
        if (kind === "invite") return void router.push(`/app/${id}/settings?section=people` as never); // People, on the app's settings page
        const r = await run({ cap: `device.${kind}`, args, caller: { kind: "app", id }, meta: pkg.utopia, tool, exec: (a) => native(kind, kind === "notify" ? { title: nm(pkg), ...(a as object) } : a, id) }); // a reminder reaches the inbox when it comes due
        if (!r.ok) throw new Error(`${nm(pkg)} ${r.text}`);
        return r.value;
      },
    });
    } catch (e) { // a damaged app file or its data: say so with a way to try again, never a blank screen or a crash
      log(id, "action", `couldn't open: ${(e as Error).message}`);
      return new Error("open");
    }
    if (screen) void rt.run([{ go: screen }], {}).catch(() => undefined); // a name the app doesn't have leaves it on its first screen
    else back.set(rt, restoreInto(id, rt)); // back on the screens it was left on
    return rt;
    // gen: rebuild after reset
  }, [pkg, allowed, gen, shut, screen]); // eslint-disable-line react-hooks/exhaustive-deps
  const runtime = built instanceof Error ? null : built;
  useEffect(() => { // another device changed this app's data: reload it
    const shown = () => JSON.stringify([library.get(id), library.shareOf(id)]); let seen = shown(); // the frame redraws only when what it shows changed: a no-op sync repainted it every round
    return library.onSynced(() => (JSON.stringify(library.data(id) ?? null) !== JSON.stringify(ownData(runtime?.data ?? {})) && runtime ? setGen((g) => g + 1) : runtime?.relink(), seen !== (seen = shown()) && setTick((n) => n + 1)));
  }, [runtime, id]);
  useEffect(() => { // an app it reads saved: relink now
    const offs = runtime && pkg ? asks(pkg.utopia).reads.filter((t) => ch.can("subscribe", t)).map((t) => ch.subscribe(t, () => runtime.relink())) : [];
    return () => offs.forEach((f) => f());
  }, [runtime, pkg, ch]);
  useEffect(() => onRan((sid) => sid === id && setGen((g) => g + 1)), [id]); // a schedule ran it without this screen: start again from what it saved
  useFocusEffect(useCallback(() => runtime?.relink(), [runtime])); // you may have changed a linked app meanwhile
  useEffect(() => void library.sync().catch(() => undefined), [id]);
  useEffect(() => { // shared with people (shared.ts): pull their changes while it's open
    const t = setInterval(() => void (library.shareOf(id) && library.syncShared(id).then(() => runtime?.relink()).catch(() => undefined)), 20_000); // relink: who's in may have changed
    return () => clearInterval(t);
  }, [id, runtime]);
  useEffect(() => void (runtime && library.opened(id)), [!!runtime]); // eslint-disable-line react-hooks/exhaustive-deps
  useKeepPlace(id, runtime);
  useEffect(() => { setHere(() => ({ path: `/app/${id}`, app: id, stack: runtime?.stack, draft: runtime?.data.draft as Record<string, unknown> | undefined })); return clearHere; }, [id, runtime]); // the assistant sees this screen and a form started on it

  const wears = pkg && one && !locked ? tint(pkg.utopia) : null; // shown as one app: the top bar (and so a phone's status bar, and the browser's) wears its colour; the menu keeps the way out
  const pick = runtime ? back.get(runtime) : null;
  return {
    pkg, runtime, shut, gen, wears, tick,
    gate: !pkg ? (missing ? (library.ids().includes(id) ? "gone" : "missing") : "loading") : built instanceof Error ? "failed" : "", // gone: listed on this device but its file won't open
    mode: { locked: locked ? "1" : "", one: one ? "1" : "", run: runtime ? "1" : "" }, // for the appframe system app
    pick: (pick ? { picked: "1", note: pick.note ?? "" } : {}) as Record<string, string>,
    header: {
      title: pkg ? nm(pkg) : "",
      ...(locked ? { headerBackVisible: false, gestureEnabled: false, headerLeft: () => null } : wears ? { headerBackVisible: false, headerLeft: () => null, headerStyle: { backgroundColor: wears.bg }, headerTintColor: wears.ink } : {}),
    },
    ink: wears?.ink === theme.color.white ? ("light" as const) : ("dark" as const),
  };
}
