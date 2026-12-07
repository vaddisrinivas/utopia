import "expo-sqlite/localStorage/install";
import { getRandomValues } from "expo-crypto";
import { router, Stack, usePathname, useRootNavigationState, type ErrorBoundaryProps } from "expo-router";
import { useEffect, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { glyph } from "../renderer/kit";
import { Btn, H, HeadBtn, Icon, Muted, page } from "../renderer/ui";
import { StatusBar } from "expo-status-bar";
import { theme } from "../renderer/theme";
import { STARTERS } from "../utopia/bundled";
import { library } from "../utopia/device";
import { startFlows } from "../utopia/flows";
import { rev } from "../utopia/sign";
import { ShareRoot } from "../utopia/share";
import { refreshToolApps } from "../utopia/tools/app";
import { lockedApp, relock, repin, settingsOpen } from "../utopia/lock";
import { installable } from "../utopia/pwa";

// Sync encryption needs secure randomness; Hermes doesn't ship crypto.getRandomValues.
globalThis.crypto ??= { getRandomValues } as unknown as Crypto;
if (!globalThis.crypto.getRandomValues) Object.assign(globalThis.crypto, { getRandomValues });

// First run: the starter apps land on the home screen.
// Every launch: starters you still have get the shipped version (your data is kept; it lives apart from the app).
const fresh = !globalThis.localStorage.getItem("utopia:apps");
for (const p of STARTERS) {
  const have = library.get(p.utopia.id);
  if (fresh || (have && rev(have) !== rev(p) && !library.signer(p.utopia.id))) library.install(p); // a copy pinned to a publisher updates from its source instead
}
refreshToolApps(library); // built-in tools update with the app
startFlows(); // workflows run on every save, across apps you opted in
installable(); // web: install to the home screen, works offline
const c = theme.color;

const OPEN = ["/settings", "/data", "/scan"]; // one app only: where Settings can still take you
const WIDE = 900; // from here up there's room for a sidebar (desktop browsers, the Mac app, tablets on their side)

/** Wide screens: every app one click away, like a desktop app's sidebar. */
function Rail({ path }: { path: string }) {
  const top = useSafeAreaInsets().top, use = library.usage(), pins = library.pinned(), score = (id: string) => (pins.includes(id) ? 1e9 : 0) + (use[id]?.n ?? 0);
  const apps = library.all().sort((a, b) => score(b.utopia.id) - score(a.utopia.id));
  const to = (href: string) => (path.startsWith("/app/") && href.startsWith("/app/") ? router.replace(href as never) : router.push(href as never)); // app to app swaps, so old ones don't pile up
  const row = (href: string, left: ReactNode, label: string) => (
    <Pressable key={href} onPress={() => path !== href && to(href)} accessibilityLabel={label} style={({ hovered }: { hovered?: boolean }) => ({ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 7, paddingHorizontal: 10, borderRadius: 10, backgroundColor: path === href ? c.raised : hovered ? c.surface : "transparent" })}>
      {left}<Text numberOfLines={1} style={{ color: c.text, fontSize: 14, flex: 1 }}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ width: 232, paddingTop: top + 10, paddingHorizontal: 8, paddingBottom: 8, gap: 2, borderRightWidth: 1, borderColor: c.border, backgroundColor: c.bg }}>
      {row("/", glyph("home", 20, c.text), "Home")}
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 2, paddingVertical: 6 }}>
        {apps.map((a) => row(`/app/${a.utopia.id}`, <Icon icon={a.utopia.icon} color={a.utopia.color} size={24} />, a.name))}
      </ScrollView>
      <View style={{ flexDirection: "row", justifyContent: "space-between", paddingTop: 6, borderTopWidth: 1, borderColor: c.border }}>
        {([["notifications-none", "Inbox", "/inbox"], ["auto-awesome", "Ask across your apps", "/chat"], ["add", "Create an app", "/create"], ["apps", "Get more apps", "/discover"], ["settings", "Settings", "/settings"]] as const).map(([icon, label, href]) => (
          <Pressable key={href} onPress={() => path !== href && to(href)} accessibilityLabel={label} hitSlop={4} style={{ padding: 8, borderRadius: 10, backgroundColor: path === href ? c.raised : "transparent" }}>{glyph(icon, 20, c.text)}</Pressable>
        ))}
      </View>
    </View>
  );
}

export default function RootLayout() {
  // One app only: every other screen (home, links, shares) leads back to it; Settings opens past the exit check.
  const path = usePathname(), ready = !!useRootNavigationState()?.key, wide = useWindowDimensions().width >= WIDE;
  const id = lockedApp(), here = path === `/app/${id}`, ok = !id || here || (settingsOpen() && OPEN.includes(path));
  useEffect(repin, []);
  useEffect(() => {
    if (here) relock();
    if (!ready || ok) return;
    const t = setTimeout(() => router.replace(`/app/${id}`)); // after this screen's first render: the router drops navigation during it
    return () => clearTimeout(t);
  }, [path, ready]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <ShareRoot>
      <StatusBar style="light" />
      <View style={{ flex: 1, flexDirection: "row", backgroundColor: c.bg }}>
        {wide && !id && <Rail path={path} />}
        <View style={{ flex: 1 }}>
          <Stack
            screenOptions={({ navigation }) => ({
              headerStyle: { backgroundColor: c.bg },
              headerTintColor: c.text,
              headerShadowVisible: false,
              contentStyle: { backgroundColor: c.bg },
              // opened from a link, nothing to go back to: a way home (the sidebar has one on wide screens)
              headerLeft: navigation.canGoBack() || wide ? undefined : () => <HeadBtn icon="home" onPress={() => router.replace("/")} />,
            })}
          />
        </View>
      </View>
      {!ok && <View style={[StyleSheet.absoluteFill, { backgroundColor: c.bg }]} />/* covered until the redirect lands, so nothing else shows */}
    </ShareRoot>
  );
}

/** Any screen that throws (a broken app file, a bad update) lands here instead of a blank screen. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <View style={[page, { flex: 1, justifyContent: "center", backgroundColor: c.bg }]}>
      <H>Something went wrong</H>
      <Muted>{error.message}</Muted>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Btn label="Try again" kind="primary" onPress={retry} />
        <Btn label="Home" kind="ghost" onPress={() => router.replace("/")} />
      </View>
    </View>
  );
}
