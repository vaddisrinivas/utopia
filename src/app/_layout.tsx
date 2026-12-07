import "expo-sqlite/localStorage/install";
import { getRandomValues } from "expo-crypto";
import { router, Stack, usePathname, useRootNavigationState, type ErrorBoundaryProps } from "expo-router";
import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import { Btn, H, Muted, page } from "../renderer/ui";
import { StatusBar } from "expo-status-bar";
import { theme } from "../renderer/theme";
import { STARTERS } from "../utopia/bundled";
import { library } from "../utopia/device";
import { startFlows } from "../utopia/flows";
import { rev } from "../utopia/sign";
import { ShareRoot } from "../utopia/share";
import { refreshToolApps } from "../utopia/tools/app";
import { lockedApp, repin } from "../utopia/lock";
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

export default function RootLayout() {
  // Locked to one app: every other screen (home, links, shares) leads back to it.
  const path = usePathname(), ready = !!useRootNavigationState()?.key;
  useEffect(repin, []);
  useEffect(() => {
    const id = lockedApp();
    if (!ready || !id || path === `/app/${id}`) return;
    const t = setTimeout(() => router.replace(`/app/${id}`)); // after this screen's first render: the router drops navigation during it
    return () => clearTimeout(t);
  }, [path, ready]);
  const away = !!lockedApp() && path !== `/app/${lockedApp()}`; // covered until the redirect lands, so nothing else shows
  return (
    <ShareRoot>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: theme.color.bg },
          headerTintColor: theme.color.text,
          headerShadowVisible: false,
          contentStyle: { backgroundColor: theme.color.bg },
        }}
      />
      {away && <View style={[StyleSheet.absoluteFill, { backgroundColor: theme.color.bg }]} />}
    </ShareRoot>
  );
}

/** Any screen that throws (a broken app file, a bad update) lands here instead of a blank screen. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <View style={[page, { flex: 1, justifyContent: "center", backgroundColor: theme.color.bg }]}>
      <H>Something went wrong</H>
      <Muted>{error.message}</Muted>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Btn label="Try again" kind="primary" onPress={retry} />
        <Btn label="Home" kind="ghost" onPress={() => router.replace("/")} />
      </View>
    </View>
  );
}
