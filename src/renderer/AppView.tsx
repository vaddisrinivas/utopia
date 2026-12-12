import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { Animated, Linking, ScrollView, View, type HostInstance, type ScrollViewProps } from "react-native";
import { isWeb, pick } from "../utopia/platform";
import type { AppRuntime } from "../utopia/runtime";
import { VirtualPage, type Page } from "./basicCatalog";
import { A2uiSurface } from "./Surface";
import { Explainable } from "./ExplainSheet";
import { KitBridge, KitHosts } from "./kit";
import { utopiaRendererCatalog } from "./utopiaCatalog";
import { locale } from "../shell/strings";
import { nm } from "../shell/strings/localize";
import { AppLookProvider } from "./look";
import { useReduceMotion } from "./motion";
import { theme } from "./theme";

const CATALOGS = [utopiaRendererCatalog];
const HOST = { openUrl: (url: string) => void Linking.openURL(url) };

/** A screen arriving: it fades in and settles up a few points. Nothing moves with reduced motion. */
function Arrive({ children }: { children: ReactNode }) {
  const still = useReduceMotion(), [v] = useState(() => new Animated.Value(still ? 1 : 0));
  useEffect(() => {
    if (still) return void v.setValue(1);
    Animated.timing(v, { toValue: 1, duration: theme.motion.base, useNativeDriver: !isWeb() }).start();
  }, [v, still]);
  return <Animated.View style={{ opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] }}>{children}</Animated.View>;
}

/** Renders whichever surface is on top of the app's navigation stack, under the app's own accent. */
export function AppView({ runtime }: { runtime: AppRuntime }) {
  const subscribe = useCallback((l: () => void) => runtime.processor.subscribe(l), [runtime]);
  const current = useSyncExternalStore(subscribe, () => runtime.current, () => runtime.current);
  return (
    <AppLookProvider name={nm(runtime.pkg)} color={runtime.pkg.utopia.color}>
      <KitHosts.Provider value={runtime.pkg.utopia.hosts ?? []}>
        <KitBridge.Provider value={runtime}>
          <Explainable runtime={runtime}><Arrive key={current}><A2uiSurface processor={runtime.processor} surfaceId={current} catalogs={CATALOGS} onAction={(m) => void runtime.onAction(m)} host={HOST} locale={locale()} /></Arrive></Explainable>
        </KitBridge.Provider>
      </KitHosts.Provider>
    </AppLookProvider>
  );
}

/** The app screen's scroller, with ScrollView's props. It tells a long List on the screen where it's scrolled to, so the List renders only the rows near the screen. */
export function AppPage({ children, ...props }: ScrollViewProps & { children: ReactNode }) {
  const [page] = useState(scroller), hold = useCallback((v: HostInstance | null) => page.hold(v), [page]);
  return (
    <VirtualPage.Provider value={page}>
      <ScrollView scrollEventThrottle={32} automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" keyboardDismissMode={pick<"interactive" | "on-drag">({ ios: "interactive" }, "on-drag")} {...props} onLayout={(e) => page.moved(undefined, e.nativeEvent.layout.height)} onScroll={(e) => page.moved(e.nativeEvent.contentOffset.y, e.nativeEvent.layoutMeasurement.height)}>
        <View ref={hold} onLayout={() => page.moved()}>{children}</View>
      </ScrollView>
    </VirtualPage.Provider>
  );
}
const scroller = (): Page & { hold(v: HostInstance | null): void; moved(y?: number, h?: number): void } => {
  const heard = new Set<(layout: boolean) => void>(), at = { y: 0, h: 0 };
  let content: HostInstance | null = null;
  return {
    at: () => at,
    content: () => content,
    hold: (v) => void (content = v),
    on: (f) => (heard.add(f), () => void heard.delete(f)),
    /** A scroll (with `y`), or a layout: the scroller's (with `h`) or its content's. */
    moved(y, h) {
      if (h !== undefined) at.h = h;
      if (y !== undefined) at.y = y;
      heard.forEach((f) => f(y === undefined));
    },
  };
};
