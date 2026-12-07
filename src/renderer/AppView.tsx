import { useCallback, useSyncExternalStore } from "react";
import { Linking } from "react-native";
import type { AppRuntime } from "../utopia/runtime";
import { A2uiSurface } from "./Surface";
import { KitHosts } from "./kit";
import { utopiaRendererCatalog } from "./utopiaCatalog";

const CATALOGS = [utopiaRendererCatalog];
const HOST = { openUrl: (url: string) => void Linking.openURL(url) };

/** Renders whichever surface is on top of the app's navigation stack. */
export function AppView({ runtime }: { runtime: AppRuntime }) {
  const subscribe = useCallback((l: () => void) => runtime.processor.subscribe(l), [runtime]);
  const current = useSyncExternalStore(subscribe, () => runtime.current, () => runtime.current);
  return (
    <KitHosts.Provider value={runtime.pkg.utopia.hosts ?? []}>
      <A2uiSurface key={current} processor={runtime.processor} surfaceId={current} catalogs={CATALOGS} onAction={(m) => void runtime.onAction(m)} host={HOST} />
    </KitHosts.Provider>
  );
}
