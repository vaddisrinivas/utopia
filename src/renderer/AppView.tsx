import { useCallback, useState, useSyncExternalStore, type ReactNode } from "react";
import { Linking, ScrollView, View, type HostInstance, type ScrollViewProps } from "react-native";
import { pick } from "../utopia/platform";
import type { AppRuntime } from "../utopia/runtime";
import { VirtualPage, type Page } from "./basicCatalog";
import { A2uiSurface } from "./Surface";
import { Explainable } from "./ExplainSheet";
import { KitBridge, KitHosts } from "./kit";
import { utopiaRendererCatalog } from "./utopiaCatalog";
import { locale } from "../shell/strings";

const CATALOGS = [utopiaRendererCatalog];
const HOST = { openUrl: (url: string) => void Linking.openURL(url) };

/** Renders whichever surface is on top of the app's navigation stack. */
export function AppView({ runtime }: { runtime: AppRuntime }) {
  const subscribe = useCallback((l: () => void) => runtime.processor.subscribe(l), [runtime]);
  const current = useSyncExternalStore(subscribe, () => runtime.current, () => runtime.current);
  return (
    <KitHosts.Provider value={runtime.pkg.utopia.hosts ?? []}>
      <KitBridge.Provider value={runtime}>
        <Explainable runtime={runtime}><A2uiSurface key={current} processor={runtime.processor} surfaceId={current} catalogs={CATALOGS} onAction={(m) => void runtime.onAction(m)} host={HOST} locale={locale()} /></Explainable>
      </KitBridge.Provider>
    </KitHosts.Provider>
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
