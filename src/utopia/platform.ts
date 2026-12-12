import { Dimensions, Platform } from "react-native";

/**
 * The one place that knows which platform this is. A capability that differs by platform is an object per platform, chosen with `pick`; code
 * that needs the platform asks `isWeb()` / `pick`, not `Platform.OS`. Read when asked, never at import, so tests can flip `Platform.OS`.
 * test/platform.test.ts holds the number of direct `Platform.OS` checks down.
 */
export type Which = "web" | "ios" | "android" | "native";
export const isWeb = () => Platform.OS === "web";
/** The adapter for this platform: the exact one (ios, android), else `native` for any phone or desktop app, else `web`; `fallback` when none fits. */
export function pick<T>(a: Partial<Record<Which, T>>, fallback?: T): T {
  const os = Platform.OS as string, r = (a as Record<string, T | undefined>)[os] ?? (os !== "web" ? a.native : undefined) ?? fallback;
  if (r === undefined) throw new Error(`Not available on ${os}`);
  return r;
}
/** What this device is, for an app's `targets` (src/utopia/targets.ts): the web, or a phone or tablet by its shorter side. */
export const deviceKind = (): "phone" | "tablet" | "web" => (isWeb() ? "web" : Math.min(Dimensions.get("window").width, Dimensions.get("window").height) >= 600 ? "tablet" : "phone");
