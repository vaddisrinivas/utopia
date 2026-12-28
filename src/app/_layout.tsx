const tools = import("../../packages/tools/register"); // the built-in tools, a chunk of their own; leave this line (and `tools.then` in start) out for a Utopia without them
import "@utopia/native/storage"; // first: theme.ts reads the saved light/dark choice as it loads
import "../shell/host"; // installs the renderer host (ADR 0096), before the renderer loads
import { getRandomValues } from "expo-crypto";
import { router, Stack, usePathname, useRootNavigationState, type ErrorBoundaryProps, DefaultTheme, ThemeProvider } from "expo-router";
import { useEffect, useState, useSyncExternalStore, type ComponentProps } from "react";
import { AppState, I18nManager, Platform, StyleSheet, View } from "react-native";
import { ScanSheet } from "@utopia/kit/ScanSheet";
import { Btn, H, HeadBtn, Muted, page, Row, toast, Toasts } from "@utopia/core/ui";
import { StatusBar } from "expo-status-bar";
import { setBackgroundColorAsync } from "expo-system-ui";
import { theme } from "@utopia/theme/theme";
import { loadStarters, startersNow } from "@utopia/runtime/bundled";
import { hiddenRoute, starterIds } from "../../packages/device/bundle";
import { firstRun } from "../../packages/device/firstRun";
import { library } from "../../packages/device/device";
import "../../packages/runner/background"; // phones: the task that runs schedules and timed rules while closed, defined before the system calls it
import { startFlows } from "../../packages/runner/flows";
import { visited } from "../../packages/device/resume";
import { startButtons, startReminders } from "../../packages/native/reminders";
import { followEntries } from "../../packages/native/follow";
import { startPushTaps } from "../../packages/native/pushTaps";
import { rev } from "@utopia/spec/sign";
import { startQuickActions } from "../../packages/native/quickActions";
import { ShareRoot } from "../../packages/native/share";
import { refreshToolApps, toolApps, ToolsView } from "../../packages/runtime/toolhost";
import { lockedApp, relock, repin, settingsOpen } from "../../packages/device/lock";
import { installable } from "../../packages/native/pwa";
import { closeShell, shellOpen, showAsOne, solo, soloLive, soloRoute, wear } from "../../packages/device/solo";
import { openStorage, takeSecretsLost } from "../../packages/sync/storage";
import { heldAtStart, heldStep, useHeld } from "../shell/held";
import { screenCaught } from "../shellui/ScreenCaught";
import { SaveBanner } from "../shell/SaveBanner";
import { KeepNote } from "../shell/KeepNote";
import { Intro } from "../shell/Intro";
import { resultBackNotMove } from "@utopia/util/popTo";
import { NavSlot, useRail, useTabs } from "../shell/NavSlot";
import { installKeys } from "../shell/keys";
import { installSkipLink } from "../shell/skipLink";
import { installTV, TVRoot } from "../shell/tvKeys";
import { isTV } from "@utopia/util/tv";
import { startWidget } from "../../packages/native/widget";
import { startVoice } from "../shell/voice";
import { startSyncWake } from "../../packages/sync/syncWake";
import { SafeAreaView } from "react-native-safe-area-context";
import { useCar } from "@utopia/native/car";
import { SysApp } from "../shell/sys";
import { startModes } from "../../packages/device/modes";
import { startNearby, stopNearby } from "../../packages/sync/nearbyHere";
import { hook } from "@utopia/util/say";
import { lang, langVersion, locale, onLang, refreshLang, rtl, t } from "../shell/strings";
import { catchCrashes, record } from "../../packages/device/crash";
import { afterHome } from "@utopia/util/lazyLib";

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
  if (heldAtStart()) return; // a held device starts nothing (Held.tsx)
  void heldStep(); // a removed workspace half erased, a packet of unsent changes still to go
  // Arabic flips the layout, once the saved language is readable: the web page's dir now; phones from the next start (a language change reloads).
  if (Platform.OS === "web") Object.assign(globalThis.document?.documentElement ?? {}, { dir: rtl() ? "rtl" : "ltr", lang: lang() });
  if (Platform.OS === "web" && globalThis.document) { globalThis.document.documentElement.style.colorScheme = theme.mode; if (theme.look.type.family) globalThis.document.documentElement.style.fontFamily = theme.look.type.family; } // the browser's own scrollbars and fields follow the palette (no white tracks on dark)
  else if (I18nManager.isRTL !== rtl()) (I18nManager.allowRTL(rtl()), I18nManager.forceRTL(rtl()));
  // First run: the starter apps land on the home screen.
  // Every launch: starters you still have get the shipped version (your data is kept; it lives apart from the app).
  const fresh = !globalThis.localStorage.getItem("utopia:apps");
  void loadStarters().then((all) => { for (const p of all) {
    const have = library.get(p.utopia.id);
    if ((fresh && starterIds().includes(p.utopia.id)) || (have && rev(have) !== rev(p) && !library.signer(p.utopia.id))) library.install(p); // a copy pinned to a publisher updates from its source instead
    if (have) library.hold(p.utopia.id, startersNow()); // what is new in it waits for a yes, the app doesn't
  } });
  if (fresh) void firstRun(); // a fork's brand.json: its own starters, AI server, one-app or kiosk mode
  void tools.then(() => { refreshToolApps(library); if (toolApps().length) afterHome(() => void import("../../packages/runtime/toolload").then((m) => m.preloadTools()), { heavy: true }); }); // built-in tools update with the app; after Home, on a good link: fetch the tools once so they work offline (ADR 0063)
  if (takeSecretsLost()) library.note({ app: "utopia", title: w("Saved keys were cleared"), body: w("This browser's site data was cleared, so the AI key and logins are gone. Enter them again in Settings.") }); // never the values
  if (Platform.OS === "web") void import("@utopia/net/secrets.web").then((m) => m.takeSecretsUnsealed() && library.note({ app: "utopia", title: w("Keys can't be saved in this browser"), body: w("This browser has no secure storage (IndexedDB or WebCrypto), so keys and logins last only until you close the tab. Use a current browser, or the app, to keep them.") }));
  startModes(); // Modes: the OS triggers for workflows (Wi-Fi, Bluetooth, focus), and an iPhone Focus switching a mode
  startFlows(); // workflows run on every save, across apps you opted in
  startWidget(); // the phone's home-screen widget: pinned apps' numbers
  startSyncWake(); // take in other devices' changes when the app returns to the front, the network returns, and now and then
  startVoice(); // Siri, Shortcuts, Spotlight, Assistant and Gemini: the apps and actions they offer, and what they ask
  startReminders(library.note, { onSave: library.onSave as never, drop: library.dropNotes }); // what came due while closed goes to the inbox; phones get the next ones handed to the OS
  if (Platform.OS !== "web") void import("@utopia/native/namesOnly").then((m) => m.startNames()); // a managed workspace's app: what the system already holds of it keeps the name only
  followEntries(); // a reminder follows its entry
  AppState.addEventListener("change", (st) => st !== "active" && visited()); // "since you were away" counts from the last time you left (resume.ts)
  startButtons((path) => router.push(`/${path}` as never), (d) => AppState.currentState === "active" && toast(d.text)); // Done, Snooze, Log, Reply, Run it: run without opening Utopia
  startPushTaps((id) => router.push(`/app/${id}` as never), (r) => r.text && toast(r.text)); // a tapped push opens the app, or runs its action link once you've allowed that app's links
}
// The web loads its saved data from IndexedDB first (the plain background shows until then); phones read it right away.
const boot = openStorage()?.then(start).catch((e) => console.error("Start-up failed", e)) ?? void start();
installable(); // web: install to the home screen, works offline
wear(lockedApp() ? null : solo()); // shown as one app: the tab and Install wear it from the first paint
const c = theme.color;
void setBackgroundColorAsync(c.bg).catch(() => undefined); // behind the screens: a phone's root view (app.json's is dark), the web page's body

/** Android: a link to an app already in the stack goes back to it (util/popTo.ts). */
const noMoves: NonNullable<ComponentProps<typeof Stack>["UNSTABLE_router"]> = (router) => (Platform.OS !== "android" ? {} : { getStateForAction: (state, action, options) => resultBackNotMove(state, router.getStateForAction(state, action, options)) });
const ground = theme.look.ground, clear = ground.backgroundColor;
const navTheme = { ...DefaultTheme, colors: { ...DefaultTheme.colors, background: clear, card: clear, border: c.border, text: c.text } }; // the router paints each screen in its theme's colour: see theme.look.ground
const OPEN = ["/settings", "/data", "/scan", "/oauth", "/docs"]; // one app only: where Settings can still take you (and any Help page)

export default function RootLayout() {
  const [up, setUp] = useState(!boot), v = useSyncExternalStore(onLang, langVersion); // a new language: the screens start over in it, no reload
  useEffect(() => void boot?.then(() => setUp(true)), []);
  useEffect(() => library.onSynced(refreshLang), []); // the language another device chose
  const held = useHeld(up); // before Home, a widget, an app or a link: a held device shows only that
  const { restricted } = useCar(); // in a car that says no to this screen: the lock, and no shell under it (packages/native/car.ts)
  return <View style={[{ flex: 1, backgroundColor: c.bg }, theme.look.ambient]}>{up && (held ? <SafeAreaView style={{ flex: 1, padding: 24 }}><SysApp id="appframe" params={held} /></SafeAreaView> : restricted ? <View style={{ flex: 1, justifyContent: "center" }}><SysApp id="car" /></View> : <Shell key={v} />)}<SaveBanner key={`b${v}`} />{up && !held && <KeepNote key={`k${v}`} />}</View>;
}

function Shell() {
  // One app only: every other screen (home, links, shares) leads back to it; Settings opens past the exit check.
  const path = usePathname(), ready = !!useRootNavigationState()?.key, rail = useRail(path), tabs = useTabs(path);
  const id = lockedApp(), here = path === `/app/${id}`, ok = !id || here || (settingsOpen() && (OPEN.includes(path) || path.startsWith("/docs/") || path.startsWith("/settings/")));
  // Shown as one app (solo.ts), not a lock: home leads to it unless its menu opened the shell. The lock above comes first.
  const gone = hiddenRoute(path); // a feature this build leaves out (brand.json bundle.hide): home instead
  const one = id ? null : soloLive(library.get), at = !!one && path === `/app/${one}`, to = soloRoute(path, one);
  const inCar = useCar().car;
  useEffect(() => void (ready && inCar && path === "/" && router.replace("/backseat")), [inCar, ready]); // eslint-disable-line react-hooks/exhaustive-deps -- a car's screen opens on the back seat
  useEffect(repin, []);
  useEffect(installKeys, []);
  useEffect(installSkipLink, []); // web: a first Tab stop that skips the navigation (WCAG 2.4.1)
  useEffect(installTV, []); // a TV remote: arrows move focus (tvKeys.web.ts)
  useEffect(startQuickActions, []); // long-press the icon: Create, Get more apps, Inbox, Ask (iOS, Android)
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
    <ShareRoot><ThemeProvider value={navTheme}>
      <StatusBar style={theme.mode === "dark" ? "light" : "dark"} />
      <TVRoot><View style={[{ flex: 1, backgroundColor: c.bg }, theme.look.ambient, isTV() && { paddingHorizontal: "3%", paddingVertical: "1.5%" }]}>{/* a TV may crop its edges: the safe area */}
        <NavSlot path={path}>
          <View role="main" style={{ flex: 1 }}>
            <Stack
              UNSTABLE_router={noMoves}
              screenLayout={screenCaught} // a screen that throws fails alone
              screenOptions={({ navigation }) => ({
                headerStyle: { backgroundColor: clear },
                headerTintColor: c.text,
                headerShadowVisible: false, title: "", // until a screen names itself: never the route's own name (ADR 0178)
                contentStyle: ground,
                // opened from a link, nothing to go back to: a way home (the sidebar has one where it shows)
                headerLeft: navigation.canGoBack() || rail || tabs ? undefined : () => <HeadBtn icon="home" a11y={t("nav.home")} onPress={() => router.replace("/")} />,
              })}
            >
              {/* One screen per app id: a deep link to another app (app/<other>) opens it fresh. Re-using the open app's screen with a new id looped "Maximum update depth" on Android. */}
              <Stack.Screen name="index" options={{ headerShown: false }} />{/* said here too: Home set it only from inside, and a second Home from a bare link showed "index" */}
              <Stack.Screen name="app/[id]/index" getId={({ params }) => String(params?.id)} />
              <Stack.Screen name="app/[id]/[screen]" getId={({ params }) => `${params?.id}/${params?.screen}`} />
            </Stack>
          </View>
        </NavSlot>
      </View></TVRoot>
      {(!ok || to) && <View style={[StyleSheet.absoluteFill, { backgroundColor: c.bg }]} />/* covered until the redirect lands, so nothing else shows */}
      <Intro path={path} ready={ready} locked={!!id} />
      <Toasts />
      <ScanSheet />
      <ToolsView />
    </ThemeProvider></ShareRoot>
  );
}

/** What fails outside a screen (the layout, a bad update) lands here instead of a blank screen. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => void record(error), [error]);
  return (
    <SafeAreaView style={[page, { flex: 1, backgroundColor: c.bg }]}>
      <H>{t("error.title")}</H>
      <Muted>{error.message}</Muted>
      <Row>
        <Btn label={t("error.retry")} kind="primary" onPress={retry} />
        <Btn label={t("nav.home")} kind="ghost" onPress={() => void retry().then(() => router.replace("/"))} />
      </Row>
      <SysApp id="bootstrap" />{/* the frozen start screen of this device (ADR 0076): a broken layer never leaves a device without a way in */}
    </SafeAreaView>
  );
}
