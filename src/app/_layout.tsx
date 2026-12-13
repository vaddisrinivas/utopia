import "../../packages/tools/register"; // the built-in tools; leave this line out for a Utopia without them
import "expo-sqlite/localStorage/install"; // first: theme.ts reads the saved light/dark choice as it loads
import { getRandomValues } from "expo-crypto";
import { router, Stack, usePathname, useRootNavigationState, type ErrorBoundaryProps } from "expo-router";
import { useEffect, useReducer, useState, useSyncExternalStore, type ReactNode } from "react";
import { AppState, I18nManager, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { glyph } from "../renderer/kit";
import { ScanSheet } from "../../packages/native/ScanSheet";
import { Btn, H, HeadBtn, IconBtn, Muted, page, Row, SideNav, toast, Toasts } from "../renderer/ui";
import { AppIcon } from "../shell/AppIcon";
import { StatusBar } from "expo-status-bar";
import { setBackgroundColorAsync } from "expo-system-ui";
import { theme } from "../renderer/theme";
import { STARTERS } from "../utopia/bundled";
import { hiddenRoute, starterIds } from "../utopia/bundle";
import { firstRun } from "../utopia/firstRun";
import { library } from "../utopia/device";
import "../../packages/runner/background"; // phones: the task that runs schedules and timed rules while closed, defined before the system calls it
import { startFlows } from "../../packages/runner/flows";
import { visited } from "../utopia/resume";
import { startButtons, startReminders } from "../../packages/native/reminders";
import { startPushTaps } from "../../packages/native/pushTaps";
import { rev } from "../utopia/sign";
import { ShareRoot } from "../../packages/native/share";
import { refreshToolApps, toolApps, ToolsView } from "../utopia/toolhost";
import { lockedApp, relock, repin, settingsOpen } from "../utopia/lock";
import { installable } from "../../packages/native/pwa";
import { closeShell, onSolo, shellOpen, showAsOne, solo, soloLive, soloRoute, wear } from "../utopia/solo";
import { openStorage, takeSecretsLost } from "../utopia/storage";
import { SaveBanner } from "../shell/SaveBanner";
import { KeepNote } from "../shell/KeepNote";
import { Fold, ranked, shelve } from "../shell/Folders";
import { Intro } from "../shell/Intro";
import { installKeys, shortcuts } from "../shell/keys";
import { installTV } from "../shell/tvKeys";
import { isTV } from "../utopia/tv";
import { listen } from "../shell/undo";
import { startWidget } from "../../packages/native/widget";
import { startVoice } from "../shell/voice";
import { startSyncWake } from "../utopia/syncWake";
import { useCar } from "../shell/car";
import { SysApp } from "../shell/sys";
import { onHome } from "../utopia/home";
import { startModes } from "../utopia/modes";
import type { UtopiaPackage } from "../utopia/package";
import { startNearby, stopNearby } from "../utopia/nearbyHere";
import { hook } from "../utopia/say";
import { lang, langVersion, locale, onLang, refreshLang, rtl, t } from "../shell/strings";
import { guardFetch } from "../utopia/build";
import { catchCrashes, record } from "../utopia/crash";

import { nm, w } from "../shell/strings/localize";
hook.w = w; // the runtime and runner say their texts through the shell words
hook.locale = locale;
hook.nm = nm;
catchCrashes(); // uncaught errors are kept, scrubbed, in Settings › Diagnostics › Crash reports; sent only if you choose

// Sync encryption needs secure randomness; Hermes doesn't ship crypto.getRandomValues.
globalThis.crypto ??= { getRandomValues } as unknown as Crypto;
if (!globalThis.crypto.getRandomValues) Object.assign(globalThis.crypto, { getRandomValues });

/** Start-up, once saved data is readable. */
function start() {
  // Arabic flips the layout, once the saved language is readable: the web page's dir now; phones from the next start (a language change reloads).
  if (Platform.OS === "web") Object.assign(globalThis.document?.documentElement ?? {}, { dir: rtl() ? "rtl" : "ltr", lang: lang() });
  if (Platform.OS === "web" && globalThis.document) globalThis.document.documentElement.style.colorScheme = theme.mode; // the browser's own scrollbars and fields follow the palette (no white tracks on dark)
  else if (I18nManager.isRTL !== rtl()) (I18nManager.allowRTL(rtl()), I18nManager.forceRTL(rtl()));
  // First run: the starter apps land on the home screen.
  // Every launch: starters you still have get the shipped version (your data is kept; it lives apart from the app).
  const fresh = !globalThis.localStorage.getItem("utopia:apps");
  for (const p of STARTERS) {
    const have = library.get(p.utopia.id);
    if ((fresh && starterIds().includes(p.utopia.id)) || (have && rev(have) !== rev(p) && !library.signer(p.utopia.id))) library.install(p); // a copy pinned to a publisher updates from its source instead
  }
  if (fresh) void firstRun(); // a fork's brand.json: its own starters, AI server, one-app or kiosk mode
  refreshToolApps(library); // built-in tools update with the app
  if (toolApps().length) void import("../utopia/toolload").then((m) => m.preloadTools()); // first run on Wi-Fi: fetch the tools once so they work offline
  if (takeSecretsLost()) library.note({ app: "utopia", title: w("Saved keys were cleared"), body: w("This browser's site data was cleared, so the AI key and logins are gone. Enter them again in Settings.") }); // never the values
  if (Platform.OS === "web") void import("../../packages/native/secrets.web").then((m) => m.takeSecretsUnsealed() && library.note({ app: "utopia", title: w("Keys can't be saved in this browser"), body: w("This browser has no secure storage (IndexedDB or WebCrypto), so keys and logins last only until you close the tab. Use a current browser, or the app, to keep them.") }));
  startModes(); // Modes: the OS triggers for workflows (Wi-Fi, Bluetooth, focus), and an iPhone Focus switching a mode
  startFlows(); // workflows run on every save, across apps you opted in
  startWidget(); // the phone's home-screen widget: pinned apps' numbers
  startSyncWake(); // take in other devices' changes when the app returns to the front, the network returns, and now and then
  startVoice(); // Siri, Shortcuts, Spotlight, Assistant and Gemini: the apps and actions they offer, and what they ask
  startReminders(library.note, { onSave: library.onSave as never, drop: library.dropNotes }); // what came due while closed goes to the inbox; phones get the next ones handed to the OS
  AppState.addEventListener("change", (st) => st !== "active" && visited()); // "since you were away" counts from the last time you left (resume.ts)
  startButtons((path) => router.push(`/${path}` as never), (d) => AppState.currentState === "active" && toast(d.text)); // Done, Snooze, Log, Reply, Run it: run without opening Utopia
  startPushTaps((id) => router.push(`/app/${id}` as never), (r) => r.text && toast(r.text)); // a tapped push opens the app, or runs its action link once you've allowed that app's links
}
// The web loads its saved data from IndexedDB first (the plain background shows until then); phones read it right away.
guardFetch(); // a custom build can limit which hosts it reaches (build.ts)
const boot = openStorage()?.then(start).catch((e) => console.error("Start-up failed", e)) ?? void start();
installable(); // web: install to the home screen, works offline
wear(lockedApp() ? null : solo()); // shown as one app: the tab and Install wear it from the first paint
const c = theme.color;
void setBackgroundColorAsync(c.bg).catch(() => undefined); // behind the screens: a phone's root view (app.json's is dark), the web page's body

const OPEN = ["/settings", "/data", "/scan", "/oauth", "/docs"]; // one app only: where Settings can still take you (and any Help page)
const WIDE = 900; // from here up there's room for a sidebar (desktop browsers, the Mac app, tablets on their side)

/** Wide screens: every app one click away, like a desktop app's sidebar; folders (and Tools) as sections you open and close. Long-press or right-click an app for its menu. */
function Rail({ path }: { path: string }) {
  const [held, hold] = useState({ id: "", n: 0 }); // long-press or right-click an app: its menu, the appframe system app's
  const s = theme.space, top = useSafeAreaInsets().top;
  const { shelves, loose } = shelve(ranked());
  const to = (href: string) => (path.startsWith("/app/") && href.startsWith("/app/") ? router.replace(href as never) : router.push(href as never)); // app to app swaps, so old ones don't pile up
  const row = (href: string, left: ReactNode, label: string, hold?: () => void) => <Row key={href} on={path === href} onPress={() => path !== href && to(href)} onLongPress={hold} accessibilityLabel={label} left={left} title={label} />;
  const app = (a: UtopiaPackage) => row(`/app/${a.utopia.id}`, <AppIcon app={a} size={24} />, a.name, () => hold((h) => ({ id: a.utopia.id, n: h.n + 1 })));
  return (
    <View role="navigation" style={{ width: 232, paddingTop: top + s(3), paddingHorizontal: s(2), paddingBottom: s(2), borderRightWidth: 1, borderColor: c.border, backgroundColor: c.bg }}>
      {/* the shortcut hint sits beside the button, not in it: the button's name is then exactly its visible text (axe label-content-name-mismatch) */}
      <View style={{ marginBottom: s(2) }}>
      <Pressable role="button" accessibilityLabel={t("launch.search")} aria-keyshortcuts={shortcuts().length ? (/⌘/.test(shortcuts()[0][0]) ? "Meta+K" : "Control+K") : undefined} onPress={() => path !== "/find" && to("/find")} style={{ flexDirection: "row", alignItems: "center", gap: s(2), paddingHorizontal: s(3), paddingRight: s(8), paddingVertical: s(2.5), borderRadius: theme.round.pill, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border }}>
        {glyph("search", 18, c.muted)}<Text numberOfLines={1} style={{ flex: 1, color: c.muted, fontSize: theme.size.sm }}>{t("launch.search")}</Text>
      </Pressable>
      {shortcuts().length ? <Text aria-hidden pointerEvents="none" style={{ position: "absolute", right: s(3), top: 0, bottom: 0, textAlignVertical: "center", lineHeight: 40, color: c.muted, fontSize: theme.size.xs }}>{shortcuts()[0][0]}</Text> : null}
      </View>
      {row("/", <View style={{ width: 24, alignItems: "center" }}>{glyph("home", 20, c.text)}</View>, t("nav.home"))}
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingVertical: s(2) }}>
        {loose.map(app)}
        {shelves.map((f) => <Fold key={f.id} nav f={f} here={path} row={app} />)}
      </ScrollView>
      <View style={{ flexDirection: "row", justifyContent: "space-between", paddingTop: s(2), borderTopWidth: 1, borderColor: c.border }}>
        {([["notifications-none", t("nav.inbox"), "/inbox"], ["apps", t("nav.discover"), "/discover"], ["settings", t("settings.title"), "/settings"]] as const).filter(([, , href]) => !hiddenRoute(href)).map(([icon, label, href]) => (
          <IconBtn key={href} icon={icon} label={label} size={20} on={path === href} onPress={() => path !== href && to(href)} />
        ))}
      </View>
      {held.id && <SysApp key={held.n} id="appframe" params={{ id: held.id, part: "menu", open: "1" }} />}
    </View>
  );
}

export default function RootLayout() {
  const [up, setUp] = useState(!boot), v = useSyncExternalStore(onLang, langVersion); // a new language: the screens start over in it, no reload
  useEffect(() => void boot?.then(() => setUp(true)), []);
  useEffect(() => library.onSynced(refreshLang), []); // the language another device chose
  const { restricted } = useCar(); // in a car that says no to this screen: the lock, and no shell under it (src/shell/car.tsx)
  return <View style={{ flex: 1, backgroundColor: c.bg }}>{up && (restricted ? <View style={{ flex: 1, justifyContent: "center" }}><SysApp id="car" /></View> : <Shell key={v} />)}<SaveBanner key={`b${v}`} />{up && <KeepNote key={`k${v}`} />}</View>;
}

function Shell() {
  // One app only: every other screen (home, links, shares) leads back to it; Settings opens past the exit check.
  const path = usePathname(), ready = !!useRootNavigationState()?.key, wide = useWindowDimensions().width >= WIDE;
  const id = lockedApp(), here = path === `/app/${id}`, ok = !id || here || (settingsOpen() && (OPEN.includes(path) || path.startsWith("/docs/") || path.startsWith("/settings/")));
  // Shown as one app (solo.ts), not a lock: home leads to it unless its menu opened the shell. The lock above comes first.
  const gone = hiddenRoute(path); // a feature this build leaves out (brand.json bundle.hide): home instead
  const one = id ? null : soloLive(library.get), at = !!one && path === `/app/${one}`, to = soloRoute(path, one), rail = wide && !isTV() && !id && (!one || (shellOpen() && !at));
  const [, redraw] = useReducer((n: number) => n + 1, 0), inCar = useCar().car;
  useEffect(() => void (ready && inCar && path === "/" && router.replace("/backseat")), [inCar, ready]); // eslint-disable-line react-hooks/exhaustive-deps -- a car's screen opens on the back seat
  useEffect(repin, []);
  useEffect(installKeys, []);
  useEffect(installTV, []); // a TV remote: arrows move focus (tvKeys.web.ts)
  useEffect(() => listen(redraw), []); // the sidebar lists apps: a remove or an Undo changes them
  useEffect(() => onHome(redraw), []); // and puts pinned ones first
  useEffect(() => onSolo(redraw), []);
  useEffect(() => (void startNearby(), stopNearby), []); // your devices nearby sync straight to each other (Settings › Storage switches it)
  useEffect(() => {
    if (here) relock();
    if (at && shellOpen()) {
      closeShell();
      if (router.canDismiss()) router.dismissAll(); // back in the app: the shell's screens go
    }
    if (!ready || (ok && !to && !gone)) return;
    const t = setTimeout(() => router.replace((!ok ? `/app/${id}` : (to ?? "/")) as never)); // after this screen's first render: the router drops navigation during it
    return () => clearTimeout(t);
  }, [path, ready, to]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { // a renamed or recoloured app: the copy follows. The browser bar takes its colour on its screen, where the top bar has it.
    const p = one ? library.get(one) : undefined;
    if (p) showAsOne(p);
    wear(p ? solo() : null, at);
  }, [one, at]);
  return (
    <ShareRoot>
      <StatusBar style={theme.mode === "dark" ? "light" : "dark"} />
      <SideNav.Provider value={rail}><View style={[{ flex: 1, flexDirection: "row", backgroundColor: c.bg }, isTV() && { paddingHorizontal: "3%", paddingVertical: "1.5%" }]}>{/* a TV may crop its edges: the safe area */}
        {rail && <Rail path={path} />}
        <View role="main" style={{ flex: 1 }}>
          <Stack
            screenOptions={({ navigation }) => ({
              headerStyle: { backgroundColor: c.bg },
              headerTintColor: c.text,
              headerShadowVisible: false,
              contentStyle: { backgroundColor: c.bg },
              // opened from a link, nothing to go back to: a way home (the sidebar has one where it shows)
              headerLeft: navigation.canGoBack() || rail ? undefined : () => <HeadBtn icon="home" a11y={t("nav.home")} onPress={() => router.replace("/")} />,
            })}
          />
        </View>
      </View></SideNav.Provider>
      {(!ok || to) && <View style={[StyleSheet.absoluteFill, { backgroundColor: c.bg }]} />/* covered until the redirect lands, so nothing else shows */}
      <Intro path={path} ready={ready} locked={!!id} />
      <Toasts />
      <ScanSheet />
      <ToolsView />
    </ShareRoot>
  );
}

/** Any screen that throws (a broken app file, a bad update) lands here instead of a blank screen. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => void record(error), [error]);
  return (
    <View style={[page, { flex: 1, justifyContent: "center", backgroundColor: c.bg }]}>
      <H>{t("error.title")}</H>
      <Muted>{error.message}</Muted>
      <Row>
        <Btn label={t("error.retry")} kind="primary" onPress={retry} />
        <Btn label={t("nav.home")} kind="ghost" onPress={() => router.replace("/")} />
      </Row>
    </View>
  );
}
