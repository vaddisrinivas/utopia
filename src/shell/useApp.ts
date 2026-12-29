// The bridge under the app frame route (src/app/app/[id]): gets the app (installed, or from the built-in catalog), builds its runtime from the
// device's hardware and the app's own permissions, keeps it fresh (sync, schedules, shares), and keeps the place it was left at (resume.ts).
// What is drawn around it, the top bar's ⋯ menu included, is the `appframe` system app.
import { offerUndo } from "@utopia/device/rowUndo";
import { prepare } from "@utopia/runtime/demoData";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { BackHandler, Keyboard, TextInput } from "react-native";
import { clearHere, setHere } from "@utopia/ai/here";
import { restoreInto, useKeepPlace } from "@utopia/device/useResume";
import { untouched } from "@utopia/device/shipped";
import { restorable, resumeOf, type Resume } from "@utopia/device/resume";
import { surfaces } from "@utopia/runtime/package";
import { toast } from "@utopia/core/ui"; import { plain, w } from "@utopia/util/say";
import { appPalette, theme } from "@utopia/theme/theme";
import { ask } from "@utopia/ai/ai";
import { loadTypes } from "@utopia/runtime/typefns";
import { smallAI } from "@utopia/ai/brain";
import { catalog, retiredApp } from "@utopia/runtime/bundled"; import { loadStarters } from "@utopia/runtime/startersLoad";
import { log } from "@utopia/net/log";
import { library, native, screenSave } from "@utopia/device/device";
import { versionsOf } from "@utopia/device/restore";
import { peopleOf, pollShare } from "@utopia/device/shareRounds";
import { checkBudget } from "@utopia/runtime/budget";
import { run } from "@utopia/runtime/capabilities";
import { note, trace } from "@utopia/device/obs";
import { rev } from "@utopia/spec/sign";
import { dataVersionOf, NATIVE, ownData, permsAsked, type UtopiaPackage } from "@utopia/runtime/package";
import { readsOpen } from "@utopia/runtime/openAsks";
import { mayKeep, reading } from "@utopia/device/workspaceShare";
import { mayNow } from "@utopia/device/askFirst";
import { actionTargets, hookAddress, recipes, rulesYaml, targets, watchTargets } from "@utopia/runner/flows";
import { asks, asksAny, open } from "@utopia/sync/channel";
import { lockedApp } from "@utopia/device/lock";
import { sealedShut } from "@utopia/sync/applock";
import { mayOpen, onRules } from "@utopia/net/rules";
import { onSolo, showAsOne, soloApp, tint, wantsSolo } from "@utopia/device/solo";
import { wayIn } from "@utopia/runtime/newForm";
import { AppRuntime, screenEnds } from "@utopia/runtime/runtime";
import { isToolApp } from "@utopia/runtime/toolhost";
import { useShut } from "./LockedApp";
import { listen } from "@utopia/util/changes";
import { stamp } from "@utopia/runtime/appsettings";
import { onScreen } from "@utopia/util/held";
import { canon } from "@utopia/util/json";
import { caret, typedIn } from "@utopia/util/typed";
import { isLocked } from "@utopia/runtime/shut";
import { mapsMayAsk } from "../shellui/maps";
import { lang } from "./strings";
import { localize, nm, said } from "./strings/localize";
import { isWeb } from "@utopia/util/platform";

const back = new WeakMap<AppRuntime, Resume | null>(); // where each runtime was picked up from
const nth = new WeakMap<AppRuntime, number>(); let made = 0; // the view's key: a new runtime always gets a new view, or a page kept from the last one writes to that one, and the next sync takes the field being typed in away

const REST = 60_000; // a page nobody wrote in for this long is not being worked in
const inField = () => caret.on || (isWeb() ? /^(INPUT|TEXTAREA|IFRAME)$/.test(document.activeElement?.tagName ?? "") : !!TextInput.State.currentlyFocusedInput?.());
let left = -1e9; // when a field was last left, in a browser: its last letters can come a moment after
if (isWeb()) globalThis.document?.addEventListener?.("focusout", () => void (left = performance.now()));
/** `a` is another version than `b`, or the copy with its formulas compiled where `b` has none. */
const other = (a: UtopiaPackage, b: UtopiaPackage) => rev(a) !== rev(b) || (!!a.utopia.computed && !b.utopia.computed);
/** Puts the built-in copy over the older one, never one for older data; what is new in it stays off until its first use asks (askFirst.ts). Whether anything changed. */
const takeNewer = (now: UtopiaPackage, p: UtopiaPackage) => {
  const newer = other(p, now) && dataVersionOf(p) >= dataVersionOf(now) && library.canUpdate(now, p);
  if (newer) library.install(p, undefined, true);
  return library.hold(p.utopia.id, [p]) || newer;
};
/** Why this person may only read the app, in their language, or undefined. */
const onlyReads = (id: string) => { const no = reading(id); return no ? said(no) : undefined; };
/** Before an action that reads another app's list an update left open: the question. After a no the rest of the action goes on, as if that app weren't here. */
const askReads = (pkg: UtopiaPackage, ops: unknown) => {
  const id = pkg.utopia.id, reads = readsOpen(ops, pkg.utopia.actions, library.openAsks(id), (a) => !!library.get(a));
  return reads.length ? mayNow(id, reads).then((no) => void (no && toast(`${nm(pkg)} ${no}`))) : undefined;
};
/** A yes counts at once in the running app, without starting it again under the person's hands. */
const takeYes = (pkg: UtopiaPackage, rt: AppRuntime, last: { may?: UtopiaPackage }, redraw: () => void) => {
  const may = library.narrow(pkg);
  if (may !== last.may) { last.may = may; rt.pkg = localize(may); rt.relink(); redraw(); }
};
/** What a native call needs of the things an update left open: its permission, and for a fetch the host (or the domain it is under). */
const needs = (id: string, kind: string, args: unknown) => {
  const perm = NATIVE[kind], open = library.openAsks(id), url = kind === "fetch" && open.length ? String((args as { url?: unknown } | null)?.url ?? args ?? "") : "";
  let host = ""; try { host = url && new URL(url).hostname; } catch { /* the gate says what is wrong with it */ }
  const under = (h: string) => host === h || host.endsWith(`.${h}`), known = (library.mayUse(id)?.utopia.hosts ?? []).some(under);
  return open.filter((t) => t === `permissions:${perm}` || (!!host && !known && t.startsWith("hosts:") && under(t.slice(6))));
};
const removed = (id: string) => !library.ids().includes(id) && library.trash().some((t) => t.id === id);

/** Whether the app may start: this device's manager allows it (ADR 0172), and what it asks for was allowed. */
const starts = (pkg: UtopiaPackage, allowed: boolean, asked: number) => mayOpen(pkg.utopia.id) && (allowed || (!asked && !asksAny(pkg.utopia)));
/** Which screen stands in for the app. gone: listed on this device but its file won't open; removed: it waits in Recently removed; managed: closed by this device's manager. */
const gateOf = (id: string, here: boolean, missing: boolean, broken: boolean) =>
  here ? (!mayOpen(id) ? "managed" : broken ? "failed" : "") : !missing ? "loading" : library.ids().includes(id) ? "gone" : removed(id) ? "removed" : "missing";
/** Start over was tapped (the place it was left at is forgotten): back to its first screen. */
const startOver = (told: boolean, id: string, rt: AppRuntime, redraw: () => void) => { if (told && back.get(rt) && !resumeOf(id)) (back.delete(rt), rt.resume(rt.stack.slice(0, 1)), redraw()); };
/** The top bar's options beside its title: the app's page colour, and no Back button while the device is locked to it or it wears its own colour as the one app shown. */
const barOf = (locked: boolean, wears: ReturnType<typeof tint> | null, page?: string) => ({
  ...(page ? { contentStyle: { backgroundColor: page } } : {}),
  ...(locked ? { headerBackVisible: false, gestureEnabled: false, headerLeft: () => null } : wears ? { headerBackVisible: false, headerLeft: () => null, headerStyle: { backgroundColor: wears.bg }, headerTintColor: wears.ink } : {}),
});

/** The app `id` on its route (at `entry`, the row a tapped reminder is about): what to show (`runtime`, else `shut`, `gate` or the consent screen), the top bar's options and `pick` (set when it was picked up where it was left). */
export function useApp(id: string, soloQ?: string, screen?: string, entry?: string) {
  const [pkg, setPkg] = useState(() => library.get(id) ?? null), [missing, setMissing] = useState(false), [tries, setTries] = useState(0), [gen, setGen] = useState(0), [tick, setTick] = useState(0);
  const [last] = useState<{ rt?: AppRuntime; key?: string; going?: AppRuntime; words?: string; may?: UtopiaPackage; mine?: unknown; on?: boolean; quiet?: boolean; own?: boolean; renew?: () => void; at?: number; wait?: ReturnType<typeof setTimeout>; look?: () => void }>({}); // the runtime a rebuild takes over from; `going`: it is still on its way to the address's screen; `mine`: the data its last save wrote; `on`: it is on screen; `at`: when a person last wrote in it
  /** Starts the app again from what is stored. That closes what is open in it, so it waits until nobody is in a field or was writing a moment ago. */
  const restart = useCallback(function go() {
    clearTimeout(last.wait);
    if (last.on && (inField() || performance.now() - left < 600 || Date.now() - (last.at ?? 0) < REST)) return void (last.wait = setTimeout(go, 1000));
    const next = library.get(id);
    setPkg((was) => (was && next && !other(next, was) ? was : next)); setGen((g) => g + 1);
  }, [id, last]);
  useEffect(() => () => clearTimeout(last.wait), [last]);
  useEffect(() => { // not installed yet: get it from the built-in catalog; installed from it: take a newer version (your data stays)
    setMissing(false); // Try again starts the load over
    const listed = (pkg ? Promise.resolve() : loadStarters().catch(() => undefined)).then(catalog).then((l) => l.find((p) => p.utopia.id === id) ?? retiredApp(id)); // a first install waits for the starters: the layout installs them unsigned, so the signed copy must go over them, never under
    if (!pkg && removed(id)) setMissing(true); // its data waits in Recently removed: an empty copy here would stand in its way
    else if (!pkg) void listed.then((p) => p ? library.fetchApp(p) : Promise.reject())
      .then((p) => (library.install(p, undefined, true), setPkg((was) => (was && rev(was) === rev(p) ? was : p)))).catch(() => setMissing(true)); // asked for twice while it loads (Try again, a change told): the same version again starts nothing over
    else void listed.then(async (p) => p && (other(p, pkg) || library.waits(id)) && (library.signer(id) || await untouched(id)) ? library.fetchApp(p) : undefined)
      .then((p) => { if (p && takeNewer(pkg, p)) { setGranted(library.granted(id)); restart(); } }).catch(() => undefined); // install refuses another publisher's copy; an installed copy stored raw (no compiled `computed`, same rev) is fetched again to compile
  }, [id, tries]); // eslint-disable-line react-hooks/exhaustive-deps
  const [granted, setGranted] = useState(() => library.granted(id));
  const [locked, setLocked] = useState(lockedApp() === id), isOne = () => !lockedApp() && soloApp() === id, [one, setOne] = useState(isOne); // shown as one app (solo.ts): not a lock
  useEffect(() => { // opened from a child-app launcher icon (utopia://app/<id>?solo=1): show Utopia as this app, so it fills the screen
    if (wantsSolo(soloQ) && pkg && lockedApp() !== id) showAsOne(pkg);
  }, [soloQ, pkg, id]);
  useEffect(() => onSolo(() => setOne(isOne())), []); // eslint-disable-line react-hooks/exhaustive-deps -- its menu stops it
  useFocusEffect(useCallback(() => (setLocked(lockedApp() === id), setOne(isOne()), setGranted(library.granted(id)), typedIn(isLocked(id) ? null : id), stamp(id), isWeb() ? undefined : () => Keyboard.dismiss()), [id])); // eslint-disable-line react-hooks/exhaustive-deps -- Settings may have changed them
  useEffect(() => onScreen(id), [id]); // what it holds (Bluetooth, a port, a player) is let go a moment after its screen closes
  // money, date, phone and unit libraries load on demand. A new page would drop letters the app has not heard yet, so the running one takes its own data again.
  useEffect(() => { if (pkg) void loadTypes(pkg).then(async (fresh) => { if (!fresh) return; await screenEnds(id, 1e9); const rt = last.rt; if (!rt) return restart(); last.quiet = true; try { rt.take(ownData(rt.data)); } finally { last.quiet = false; } setTick((n) => n + 1); }); }, [pkg, restart, last, id]);
  const perms = pkg ? permsAsked(pkg.utopia) : [];
  const allowed = granted || (!!pkg && isToolApp(pkg)); // built-in tools are part of Utopia: no consent screen
  const shut = useShut(id); // a locked app (applock.ts): no runtime until it opens

  const ch = useMemo(() => open(id), [id]); // every read and write of this app's screen goes through its channel handle
  const built = useMemo((): AppRuntime | Error | null => {
    if (!pkg || shut || !starts(pkg, allowed, perms.length)) return null;
    const tool = isToolApp(pkg); // built-in tools are exempt from call budgets
    const wantsHistory = JSON.stringify(pkg).includes('"itemHistory"'); // only an app that asks gets its kept versions mounted
    let rt: AppRuntime;
    let building = true; // this memo runs while React renders: a save now (the constructor persists the filled-in and computed data) would tell other screens' listeners to setState mid-render ("Cannot update a component while rendering a different component"), so it waits for a microtask
    queueMicrotask(() => { building = false; });
    try {
    let back: ReturnType<typeof offerUndo>; // the Undo of the save just made: the app's own note comes right after it, in its place, and keeps the button
    let took = true; const store = (d: Parameters<typeof ch.save>[0]) => (took = ch.save(d) !== false); // false: the device refused it, and its banner says so
    let keep = screenSave(id, store); last.renew = () => void (keep = screenSave(id, store));
    const put = (d: Parameters<typeof keep>[0], undo = true) => { const was = library.data(id); if (!library.ids().includes(id)) return w("{name} is no longer on this device, so this wasn't saved", { name: nm(pkg) }); d = mayKeep(id, was, d); Object.assign(last, { mine: d, own: undo && !last.quiet }); took = true; if (keep(d)) queueMicrotask(() => last.look?.()); last.own = false; back = undo ? offerUndo(id, was, library.data(id)) : undefined; queueMicrotask(() => void (back = undefined)); return took; }; // stale: show what is stored
    rt = new AppRuntime(localize(library.narrow(pkg)), prepare(pkg, library.data(id)), { // seed rows are demo data: a fresh install starts empty (ADR 0077) // in the person's language: shipped common words + this device's translations
      save: (d) => (building ? queueMicrotask(() => void put(d, false)) : put(d)),
      lang: lang(),
      refuse: () => library.readOnly(id),
      reads: () => onlyReads(id),
      toast: (m) => toast(plain(m) || (back ? w("Removed") : ""), back),
      failed: (kind, m) => { if (!(kind === "action" && note(id, m))) log(id, kind, m); }, // an app that turned logs on (Settings › its page) keeps the line through obs
      timed: (name, ms) => void trace(id, name, ms),
      ask: smallAI() ? async (p) => {
        const no = (await mayNow(id, ["permissions:ai"])) ?? checkBudget(id, "ask", tool);
        if (no) throw Object.assign(new Error(`${nm(pkg)} ${no}`), { name: "Refused" });
        return ask(smallAI(p.length)!, p, id);
      } : undefined,
      linked: () => ({ ...ch.linked(), ...(wantsHistory ? { $history: versionsOf(id) } : {}), $share: peopleOf(id), ...(library.narrow(pkg).utopia.permissions?.includes("flows") ? { $yaml: rulesYaml(), $targets: targets(), $actions: actionTargets(), $watches: watchTargets(), $hook: hookAddress(), $recipes: recipes() } : {}) }) as never,
      native: async (kind, args) => {
        if (kind === "invite") return void router.push(`/app/${id}/settings?section=people` as never); // People, on the app's settings page
        const no = await mayNow(id, needs(id, kind, args));
        const r = no ? { ok: false, text: no, value: undefined } : await run({ cap: `device.${kind}`, args, caller: { kind: "app", id }, meta: library.narrow(pkg).utopia, tool, exec: (a) => native(kind, kind === "notify" ? { title: nm(pkg), ...(a as object) } : a, id) }); // a reminder reaches the inbox when it comes due
        if (!r.ok) throw Object.assign(new Error(!no && (args as { follows?: boolean } | undefined)?.follows ? r.text : `${nm(pkg)} ${r.text}`), no ? { name: "Refused" } : {}); // error-ok: r.text is already in the person's words // that one is a whole sentence
        return r.value;
      },
      before: (ops) => askReads(pkg, ops),
    });
    } catch (e) { // a damaged app file or its data: say so with a way to try again, never a blank screen or a crash
      log(id, "action", `couldn't open: ${(e as Error).message}`);
      return new Error("open");
    }
    const key = [id, screen, entry].join(" "), was = last.key === key && last.going !== last.rt ? last.rt : undefined; // one that never got there is not where the person was
    const to = wayIn(rt.pkg, rt.data, screen, entry);
    if (was) { // rebuilt while open (another device's change, a new version): stay on the screens you are on
      const stack = restorable({ stack: was.stack, at: 0 }, surfaces(rt.pkg));
      if (stack.length) rt.resume(stack);
      back.set(rt, back.get(was) ?? null);
    } else if (to) Object.assign(last, { going: rt }), void rt.run(to.ops as never, to.event).catch(() => undefined).then(() => last.going === rt && Object.assign(last, { going: undefined })); // a name the app doesn't have leaves it on its first screen
    else back.set(rt, restoreInto(id, rt)); // back on the screens it was left on
    Object.assign(last, { rt, key, words: JSON.stringify(localize(pkg)), may: library.narrow(pkg) });
    nth.set(rt, ++made); mapsMayAsk(rt, id);
    return rt;
    // gen: rebuild after reset
  }, [pkg, allowed, gen, shut, screen, entry]); // eslint-disable-line react-hooks/exhaustive-deps
  const runtime = built instanceof Error ? null : built;
  useFocusEffect(useCallback(() => { // Android's Back goes back a screen of the app first; on its first screen it leaves, unless this is the one app shown
    if (isWeb()) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!runtime || runtime.stack.length < 2) return locked;
      void runtime.run([{ back: true }], {});
      return true;
    });
    return () => sub.remove();
  }, [runtime, locked]));
  useEffect(() => { // something changed outside this screen
    const shown = () => JSON.stringify([library.get(id), library.shareOf(id)]); let seen = shown(); // the frame redraws only when what it shows changed: a no-op sync repainted it every round
    const look = (told = false) => {
      const next = library.get(id);
      if (!next) return void (pkg && (Object.assign(last, { at: 0 }), setPkg(null), setMissing(true))); // removed: the gate says so
      if (pkg && !runtime && !told && !other(next, pkg)) return; // asking first, locked or failed: nothing to refresh
      if (!runtime || !pkg || other(next, pkg) || JSON.stringify(localize(pkg)) !== last.words) return restart(); // another version, or its words in another language: the whole file on both sides
      takeYes(pkg, runtime, last, () => setTick((n) => n + 1));
      startOver(told, id, runtime, () => setTick((n) => n + 1));
      const now = library.data(id);
      if (canon(now ?? null) === canon(ownData(runtime.data))) return runtime.relink();
      if (runtime.acting) return; // its save at the end brings both together, and this comes again
      last.quiet = true; last.renew?.(); // its saves count from what it shows now
      try { runtime.take(prepare(pkg, now)); } finally { last.quiet = false; }
    };
    const see = (told?: boolean) => void (sealedShut(id) || look(told)); // locked, maybe in another tab: the lock screen takes over (useShut), and `$locked` is not data to fill with examples
    Object.assign(last, { on: !!runtime, look: see });
    const offs = [
      library.onSynced(() => (library.granted(id) !== granted && setGranted(!granted), see(), seen !== (seen = shown()) && setTick((n) => n + 1))),
      listen(() => (setGranted(library.granted(id)), setTries((n) => n + 1), see(true))), // Allow, Try again, a reset or its Undo
      library.onSave((sid, _, now) => { if (sid !== id) return; if (last.own) last.at = Date.now(); if (now !== last.mine) queueMicrotask(() => last.look?.()); }), // saved from elsewhere (a schedule, the assistant, the watch, History)
    ];
    return () => offs.forEach((f) => f());
  }, [runtime, pkg, id, last, restart, granted]);
  useEffect(() => { // an app it reads saved, or a workplace's rules came (they may close it to this one): relink now
    const offs = runtime && pkg ? [onRules(() => runtime.relink()), ...asks(pkg.utopia).reads.filter((t) => ch.can("subscribe", t)).map((t) => ch.subscribe(t, () => runtime.relink()))] : [];
    return () => offs.forEach((f) => f());
  }, [runtime, pkg, ch]);
  useFocusEffect(useCallback(() => runtime?.relink(), [runtime])); // you may have changed a linked app meanwhile
  useEffect(() => void library.sync().catch(() => undefined), [id]);
  useEffect(() => { // shared with people (shared.ts): pull their changes while it's open
    const t = setInterval(() => void (pollShare(id)?.then(() => runtime?.relink()).catch(() => undefined)), 20_000); // relink: who's in may have changed
    return () => clearInterval(t);
  }, [id, runtime]);
  useEffect(() => void (runtime && library.opened(id)), [!!runtime]); // eslint-disable-line react-hooks/exhaustive-deps
  useKeepPlace(id, runtime);
  const say = useCallback(() => { const h = () => ({ path: `/app/${id}`, app: id, stack: runtime?.stack, draft: runtime?.data.draft as Record<string, unknown> | undefined }); setHere(h); return () => clearHere(h); }, [id, runtime]); useEffect(say, [say]); useFocusEffect(say); // which app is on screen, for the assistant and sync

  const wears = pkg && one && !locked ? tint(pkg.utopia) : null; // shown as one app: the top bar (and so a phone's status bar, and the browser's) wears its colour; the menu keeps the way out
  const pick = runtime ? back.get(runtime) : null, page = runtime ? appPalette(runtime.pkg.utopia.look)?.bg : undefined; // the app's own page colour (ADR 0155) fills its whole screen
  return {
    pkg, runtime, shut, gen: runtime ? nth.get(runtime)! : 0, wears, tick,
    gate: gateOf(id, !!pkg, missing, built instanceof Error),
    mode: { locked: locked ? "1" : "", one: one ? "1" : "", run: runtime ? "1" : "" }, // for the appframe system app
    pick: (pick ? { picked: "1", note: pick.note ?? "" } : {}) as Record<string, string>,
    header: { title: pkg ? nm(pkg) : "", ...barOf(locked, wears, page) },
    ink: wears?.ink === theme.color.white ? ("light" as const) : ("dark" as const),
  };
}
