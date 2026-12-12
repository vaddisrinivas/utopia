import * as Clipboard from "expo-clipboard";
import { AboutCard } from "../../../shell/AboutCard";
import { clearHere, setHere } from "../../../utopia/here";
import { restoreInto, useKeepPlace } from "../../../shell/useResume";
import { endResume, saveResume, type Resume } from "../../../utopia/resume";
import { Stack, router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StatusBar } from "expo-status-bar";
import { BackHandler, Platform, Pressable, ScrollView, Text, View } from "react-native";
import { AppPage, AppView } from "../../../renderer/AppView";
import { theme } from "../../../renderer/theme";
import { glyph } from "../../../renderer/kit";
import { Btn, Card, Empty, Field, H, HeadBtn, Menu, Muted, page, QRSheet, Row, Sheet, toast, type MenuItem } from "../../../renderer/ui";
import { AppIcon } from "../../../shell/AppIcon";
import { ask } from "../../../utopia/ai";
import { loadTypes } from "../../../utopia/typefns";
import { smallAI } from "../../../utopia/brain";
import { STARTERS, catalog } from "../../../utopia/bundled";
import { log } from "../../../utopia/log";
import { library, linkFor, native, sharePackage, STOLEN } from "../../../utopia/device";
import { people } from "../../../utopia/shared";
import { checkBudget } from "../../../utopia/budget";
import { checkNative } from "../../../utopia/perms";
import { fingerprint, rev } from "../../../utopia/sign";
import { asksMore, connectorAsks, gate, ownData, schedules } from "../../../utopia/package";
import { onRan } from "../../../../packages/runner/headless";
import { scheduleText, whileOpen } from "../../../../packages/runner/schedule";
import { actionTargets, hookAddress, recipes, rulesYaml, targets, watchTargets } from "../../../../packages/runner/flows";
import { linkProblems, linked } from "../../../utopia/home";
import { askLines, asks, asksAny, open } from "../../../utopia/channel";
import { canUseFace, hasCode, lockedApp, pass } from "../../../utopia/lock";
import { deviceKind } from "../../../utopia/platform";
import { hereDevices, wontWork } from "../../../utopia/targets";
import { openShell, showAsOne, soloApp, stopSolo, tint, wantsSolo } from "../../../utopia/solo";
import { AppRuntime } from "../../../utopia/runtime";
import { lang, t } from "../../../shell/strings";
import { forget, localize, translateApp, translations } from "../../../shell/strings/localize";
import { isToolApp } from "../../../utopia/toolhost";
import { CsvSheet } from "../../../shell/CsvSheet";
import { ShareSheet } from "../../../shell/ShareSheet";
import { SyncDot } from "../../../shell/SyncDot";
import { LockedApp, useShut } from "../../../shell/LockedApp";
import { why } from "../../../utopia/why";
import { listen, removeApp, resetData } from "../../../shell/undo";
import { hidden } from "../../../utopia/bundle";
import { Ways, useWays } from "../../../shell/Ways";


import { nm, w } from "../../../shell/strings/localize";
/** What an app may touch: an update that asks for more waits for Discover › Update instead of arriving on its own. */

const useLabel = (use: string, problem?: string) => {
  const [app, key] = use.split("/");
  return w("Read your {app} › {key}", { app: nm(library.get(app), app), key }) + (problem ? ` (${problem})` : "");
};

/** One app only, with an exit code: Face ID / fingerprint or the code opens Settings, where it changes. */
function UnlockSheet({ onClose }: { onClose: () => void }) {
  const [pin, setPin] = useState(""), [face, setFace] = useState(false), [wrong, setWrong] = useState(false);
  useEffect(() => void canUseFace().then(setFace), []);
  const done = (ok: boolean) => (ok ? (onClose(), router.push("/settings")) : setWrong(true));
  return (
    <Sheet open onClose={onClose} panel>
      <Muted>{w("Only this app shows. Enter the exit code to change that in Settings.")}</Muted>
      {face && <Btn label={w("Use Face ID")} kind="primary" onPress={() => void pass().then(done)} />}
      <Field value={pin} onChangeText={(t) => {
        const p = t.replace(/\D/g, "");
        setPin(p), setWrong(false);
        if (p.length >= 4) void pass(p).then((ok) => ok && done(true)); // the right code opens at once: the number pad has no Return key
      }} keyboardType="number-pad" secureTextEntry maxLength={12} placeholder={w("Exit code")} accessibilityLabel={w("Exit code")} onSubmitEditing={() => void pass(pin).then(done)} />
      {wrong && <Text style={{ color: theme.color.danger, fontSize: theme.size.sm }}>{w("That code doesn't match.")}</Text>}
      <Row>
        <Btn label={w("Open Settings")} kind={face ? "default" : "primary"} disabled={pin.length < 4} onPress={() => void pass(pin).then(done)} />
        <Btn label={w("Cancel")} kind="ghost" onPress={onClose} />
      </Row>
    </Sheet>
  );
}

const back = new WeakMap<AppRuntime, Resume | null>(); // where each runtime was picked up from

export default function AppScreen() {
  const { id, solo: soloQ, screen } = useLocalSearchParams<{ id: string; solo?: string; screen?: string }>(); // utopia://app/<id>/<screen> opens that screen of the app
  const [pkg, setPkg] = useState(() => library.get(id) ?? null), [missing, setMissing] = useState(false), [tries, setTries] = useState(0);
  useEffect(() => { // not installed yet: get it from the built-in catalog; installed from it: take a newer version (your data stays)
    setMissing(false); // eslint-disable-line react-hooks/set-state-in-effect -- Try again starts the load over
    const listed = catalog().then((l) => l.find((p) => p.utopia.id === id));
    if (!pkg) void listed.then((p) => p ? library.fetchApp(p) : Promise.reject())
      .then((p) => (library.install(p), setPkg(p))).catch(() => setMissing(true));
    else if (library.signer(id)) void listed.then((p) => p && rev(p) !== rev(pkg) ? library.fetchApp(p) : undefined)
      .then((p) => p && !asksMore(pkg.utopia, p.utopia) && (library.install(p), setPkg(p))).catch(() => undefined); // install refuses another publisher's copy
  }, [id, tries]); // eslint-disable-line react-hooks/exhaustive-deps
  const [granted, setGranted] = useState(() => library.granted(id));
  const [menu, setMenu] = useState(false);
  const [locked, setLocked] = useState(lockedApp() === id), [leaving, setLeaving] = useState(false);
  const isOne = () => !lockedApp() && soloApp() === id, [one, setOne] = useState(isOne); // shown as one app (solo.ts): not a lock
  useEffect(() => { // opened from a child-app launcher icon (utopia://app/<id>?solo=1): show Utopia as this app, so it fills the screen
    if (wantsSolo(soloQ) && pkg && lockedApp() !== id) (showAsOne(pkg), setOne(true)); // eslint-disable-line react-hooks/set-state-in-effect
  }, [soloQ, pkg, id]);
  useFocusEffect(useCallback(() => (setLocked(lockedApp() === id), setOne(isOne())), [id])); // eslint-disable-line react-hooks/exhaustive-deps -- Settings may have changed them
  useEffect(() => { // the one app shown: Android's back button stays here
    if (!locked) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => true);
    return () => sub.remove();
  }, [locked]);
  const [csv, setCsv] = useState<"export" | "import" | null>(null), [ways, setWays] = useState(false), others = useWays(id);
  const [qr, setQr] = useState({ title: "", text: "" }), [sharing, setSharing] = useState(false);
  const [gen, setGen] = useState(0);
  useEffect(() => { if (pkg) void loadTypes(pkg).then((fresh) => fresh && setGen((g) => g + 1)); }, [pkg]); // money, date, phone and unit libraries load on demand; the app starts again once they are in
  useEffect(() => listen(() => library.get(id) && setGen((g) => g + 1)), [id]); // a reset, or its Undo: start again from the data there now
  const perms = pkg?.utopia.permissions ?? [];
  const shipped = !!pkg && STARTERS.some((p) => p.utopia.id === id && rev(p) === rev(pkg)); // the copy Utopia ships, unchanged
  const allowed = granted || (!!pkg && isToolApp(pkg)); // built-in tools are part of Utopia: no consent screen
  const shut = useShut(id); // a locked app (applock.ts): no runtime until it opens

  const ch = useMemo(() => open(id), [id]); // every read and write of this app's screen goes through its channel handle
  const built = useMemo((): AppRuntime | Error | null => {
    if (!pkg || shut || (!allowed && (perms.length || asksAny(pkg.utopia)))) return null;
    const tool = isToolApp(pkg); // built-in tools are exempt from call budgets
    let rt: AppRuntime;
    try {
    rt = new AppRuntime(localize(pkg), library.data(id), { // in the person's language: shipped common words + this device's translations
      save: (d) => ch.save(d),
      lang: lang(),
      toast,
      failed: (kind, m) => log(id, kind, m),
      ask: smallAI() ? (p) => {
        const no = checkBudget(id, "ask", tool);
        if (no) throw new Error(`${nm(pkg)} ${no}`);
        return ask(smallAI(p.length)!, p);
      } : undefined,
      linked: () => ({ ...ch.linked(), $share: people(library.sharedBase(id), library.shareOf(id)), ...(perms.includes("flows") ? { $yaml: rulesYaml(), $targets: targets(), $actions: actionTargets(), $watches: watchTargets(), $hook: hookAddress(), $recipes: recipes() } : {}) }) as never,
      native: (kind, args) => {
        if (kind === "invite") return Promise.resolve(void setSharing(true)); // the live-share sheet, from inside the app
        const no = gate(pkg.utopia, kind, args) ?? checkNative(id, kind) ?? checkBudget(id, kind, tool);
        if (no) throw new Error(`${nm(pkg)} ${no}`);
        return native(kind, kind === "notify" ? { title: nm(pkg), ...(args as object) } : args, id); // a reminder reaches the inbox when it comes due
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
  // Another device changed this app's data: reload it.
  useEffect(() => library.onSynced(() => {
    const own = ownData(runtime?.data ?? {});
    if (runtime && JSON.stringify(library.data(id) ?? null) !== JSON.stringify(own)) setGen((g) => g + 1);
    else runtime?.relink();
  }), [runtime, id]);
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
  useEffect(() => { setHere(() => ({ path: `/app/${id}`, app: id, draft: runtime?.data.draft as Record<string, unknown> | undefined })); return clearHere; }, [id, runtime]); // the assistant sees this screen and a form started on it

  if (!pkg) {
    const gone = missing && library.ids().includes(id); // listed on this device but its file won't open
    return missing
      ? <Empty icon="error-outline" title={gone ? w("This app's file is missing or damaged") : w("App not found.")} note={gone ? w("Your data is untouched. Try again, or get the app again from Discover.") : w("It isn't on this device and Utopia couldn't fetch it. Check your connection and try again.")}>
          <Row><Btn label={w("Try again")} kind="primary" onPress={() => (setPkg(library.get(id) ?? null), setTries((n) => n + 1))} />{gone && <Btn label={w("Discover")} onPress={() => router.push("/discover")} />}</Row>
        </Empty>
      : <Empty note={w("Loading…")} />;
  }
  const wont = wontWork(pkg, hereDevices(deviceKind())); // what won't work on this device, said plainly; the app still opens
  // Shown as one app: the top bar (and so a phone's status bar, and the browser's) wears its colour; the menu keeps the way out.
  const wears = tint(pkg.utopia);
  const solos: MenuItem[] = [
    { label: w("Open Utopia"), icon: "apps", onPress: () => (openShell(), router.push("/")) },
    { label: w("Stop showing as one app"), icon: "fullscreen-exit", onPress: () => (stopSolo(), setOne(false), toast(w("Utopia shows all your apps again"))) },
  ];
  const title = locked
    ? <Stack.Screen options={{ title: nm(pkg), headerBackVisible: false, gestureEnabled: false, headerLeft: () => null, headerRight: () => (hasCode() ? <HeadBtn icon="lock" a11y="Unlock" onPress={() => setLeaving((l) => !l)} /> : <HeadBtn icon="settings" a11y="Settings" onPress={() => router.push("/settings")} />) }} />
    : one
      ? <><StatusBar style={wears.ink === theme.color.white ? "light" : "dark"} /><Stack.Screen options={{ title: nm(pkg), headerBackVisible: false, headerLeft: () => null, headerStyle: { backgroundColor: wears.bg }, headerTintColor: wears.ink,
          headerRight: () => <Pressable role="button" accessibilityLabel={w(w("App menu"))} hitSlop={theme.space(1)} onPress={() => setMenu((m) => !m)} style={{ padding: theme.space(2), marginHorizontal: Platform.OS === "web" ? theme.space(3) : 0 }}>{glyph("more-horiz", 22, wears.ink)}</Pressable> }} /></>
      : <Stack.Screen options={{ title: nm(pkg), headerRight: () => <HeadBtn icon="more-horiz" a11y={w("App menu")} onPress={() => setMenu((m) => !m)} /> }} />;

  if (shut) return <View style={{ flex: 1 }}>{title}<LockedApp id={id} pkg={pkg} /></View>;
  if (built instanceof Error && !shut)
    return <View style={{ flex: 1 }}>{title}<Empty icon="error-outline" title={w("This app couldn't open")} note={w("Your data is untouched. Try again, or look in History for an earlier version.")}><Row><Btn label={w("Try again")} kind="primary" onPress={() => setGen((g) => g + 1)} /><Btn label={w("History")} onPress={() => router.push({ pathname: "/history", params: { id } })} /></Row></Empty></View>;
  if (!runtime)
    return (
      <View style={{ flex: 1 }}>
      {title}
      <CsvSheet pkg={pkg} id={id} mode={csv} onClose={() => setCsv(null)} onChanged={() => setGen((g) => g + 1)} />
      {leaving && <UnlockSheet onClose={() => setLeaving(false)} />}
      {one && <Menu open={menu} onClose={() => setMenu(false)} items={solos} />}
      <ScrollView contentContainerStyle={[page, { alignItems: "center", paddingTop: 48 }]}>
        <AppIcon app={pkg} size={88} />
        <H>{nm(pkg)}</H>
        <Muted>{pkg.description ? w(pkg.description) : ""}</Muted>
        <AboutCard pkg={pkg} />
        <Card style={{ alignSelf: "stretch", gap: theme.space(2) }}>
          <Text style={{ color: theme.color.text, fontSize: theme.size.md, fontWeight: "600" }}>{w("This app would like:")}</Text>
          {perms.map((p) => <Muted key={p}>• {why(p)}</Muted>)}
          {pkg.utopia.hosts?.length ? <Muted>{w("• Load content from {hosts}", { hosts: pkg.utopia.hosts.join(", ") })}</Muted> : null}
          {connectorAsks(pkg.utopia).map((c) => <Muted key={c}>{w("• Use your {c} account (you connect it in Settings → Connections)", { c })}</Muted>)}
          {(pkg.utopia.uses ?? []).map((u) => <Muted key={u}>• {useLabel(u, linkProblems(pkg)[u])}</Muted>)}
          {askLines(pkg.utopia).map((l) => <Muted key={l}>• {l}</Muted>)}
          {pkg.utopia.shares?.length ? <Muted>{w("It lets other apps you approve read: {keys}.", { keys: pkg.utopia.shares.join(", ") })}</Muted> : null}
          {schedules(pkg).map((s, i) => <Muted key={`s${i}`}>• {scheduleText(s)}</Muted>)}
          {schedules(pkg).length ? <Muted>{whileOpen()}</Muted> : null}
          <Muted>{w("It can't run code or reach anything else. Your data stays on this device.")}</Muted>
          <Row>{glyph(library.signer(id) || shipped ? "verified-user" : "gpp-maybe", 16, theme.color.muted)}<Muted>{library.signer(id) ? w("Signed by publisher {p1}", { p1: fingerprint(library.signer(id)) }) : shipped ? w("Comes with Utopia.") : w("Not signed: only open apps you trust.")}</Muted></Row>
          {library.stolen(id) ? <Muted>{STOLEN}</Muted> : null}
        </Card>
        <Btn label={w("Allow & open")} kind="primary" onPress={() => (library.grant(id), setGranted(true))} />
      </ScrollView>
      </View>
    );

  const share = async () => {
    const link = linkFor(pkg);
    if (Platform.OS === "web" && navigator.share) await navigator.share({ title: nm(pkg), url: link }).catch(() => undefined);
    else (await Clipboard.setStringAsync(link), toast(w("Link copied — anyone can open it")));
  };
  const translate = async (ai = library.ai()) => {
    if (!ai) return toast(t("translate.noAI"));
    toast(t("translate.busy", { app: nm(pkg) }));
    try {
      toast(t("translate.done", { app: nm(pkg), n: await translateApp(ai, pkg) }));
      setGen((g) => g + 1);
    } catch (e) {
      toast(t("translate.failed", { app: nm(pkg), msg: (e as Error).message }));
    }
  };
  const actions: MenuItem[] = [
    ...(lang() === "en" ? [] : [{ label: t("translate.this"), icon: "translate", onPress: () => void translate() }]),
    ...(Object.keys(translations(id)).length ? [{ label: t("translate.original"), icon: "undo", onPress: () => (forget(id), setGen((g) => g + 1)) }] : []),
    ...(others.length ? [{ label: w("Other ways to use this"), icon: "style", onPress: () => setWays(true) }] : []),
    { label: w("QR code"), icon: "qr-code", onPress: () => setQr({ title: nm(pkg), text: linkFor(pkg) }) },
    { label: w("QR code with my data"), icon: "qr-code-2", onPress: () => setQr({ title: w("{name} + your data", { name: nm(pkg) }), text: linkFor(pkg, library.data(id)) }) },
    { label: w("Share link"), icon: "link", onPress: share },
    { label: w("Share file"), icon: "ios-share", onPress: () => void sharePackage(pkg) },
    { label: library.shareOf(id) ? w("Shared data") : w("Share data live"), icon: "group", onPress: () => setSharing(true) },
    ...(hidden("create") ? [] : [{ label: w("Remix with AI"), icon: "auto-awesome", onPress: () => router.push({ pathname: "/create", params: { base: id } }) }]),
    { label: w("Export a list as CSV"), icon: "file-download", onPress: () => setCsv("export") },
    { label: w("Import CSV"), icon: "file-upload", onPress: () => setCsv("import") },
    { label: w("Park with a note"), icon: "bookmark-add", name: { yes: w("Park"), onName: (note: string) => (saveResume(id, runtime!.stack, note.trim() || w("Parked")), toast(w("Parked {name}", { name: nm(pkg) })), router.canGoBack() ? router.back() : router.replace("/")) } },
    { label: w("History"), icon: "history", onPress: () => router.push({ pathname: "/history", params: { id } }) },
    ...(library.conflicts().some((c) => !c.done && c.app === id) ? [{ label: w("Conflicts ({n})", { n: library.conflicts().filter((c) => !c.done && c.app === id).length }), icon: "compare-arrows", onPress: () => router.push({ pathname: "/conflicts", params: { app: id } }) }] : []),
    { label: w("Reset data"), icon: "restart-alt", danger: true, ask: { title: w("Reset {name}?", { name: nm(pkg) }), note: w("Everything you added goes and it starts as new. History keeps a copy."), yes: w("Reset data") },
      onPress: () => toast(w("Reset {name}", { name: nm(pkg) }), resetData(id)) },
    { label: w("Remove"), icon: "delete-outline", danger: true, ask: { title: w("Remove {name}?", { name: nm(pkg) }), note: w("The app and its data leave this device."), yes: w("Remove") },
      onPress: () => (toast(w("Removed {name}", { name: nm(pkg) }), removeApp(id)), router.canGoBack() ? router.back() : router.replace("/")) },
  ];

  const pick = runtime ? back.get(runtime) : null;
  return (
    <View style={{ flex: 1 }}>
      {title}
      <Ways id={id} open={ways} onClose={() => setWays(false)} />
      <QRSheet {...qr} onClose={() => setQr({ title: "", text: "" })} />
      <ShareSheet pkg={pkg} id={id} open={sharing} onClose={() => (setSharing(false), runtime.relink())} />
      <CsvSheet pkg={pkg} id={id} mode={csv} onClose={() => setCsv(null)} onChanged={() => setGen((g) => g + 1)} />
      {leaving && <UnlockSheet onClose={() => setLeaving(false)} />}
      <Menu open={menu && !locked} onClose={() => setMenu(false)} items={one ? [...solos, ...actions] : actions} />
      <AppPage contentContainerStyle={page} keyboardShouldPersistTaps="handled">
        {!one && <SyncDot id={id} />}
        {wont.length ? <Muted>{wont.join(". ")}</Muted> : null}
        {pick ? (
          <Row>
            <Muted>{pick.note ? w("Picked up where you left off: {note}", { note: pick.note }) : w("Picked up where you left off.")}</Muted>
            <Btn small kind="ghost" label={w("Start over")} onPress={() => (endResume(id), setGen((g) => g + 1))} />
          </Row>
        ) : null}
        <AppView key={gen} runtime={runtime} />
      </AppPage>
    </View>
  );
}
