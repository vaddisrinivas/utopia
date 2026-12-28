// Home-screen quick actions (long-press Utopia's icon): UIApplicationShortcutItem on iOS and iPadOS, ShortcutManager on Android, through expo-quick-actions (MIT).
// The same places as the web app's shortcuts (public/manifest.webmanifest) and the Mac Dock menu; each runs the shell's `open` command (src/shell/commands.ts).
import * as QuickActions from "expo-quick-actions";
import { osName } from "@utopia/util/platform";
import { t } from "@utopia/util/say";

/** [title key, screen, iOS system icon]. Android's pictures are `place_<screen>`, made at prebuild (plugins/voice.js). */
export const PLACES = [["nav.create", "/create", "compose"], ["nav.discover", "/discover", "search"], ["nav.inbox", "/inbox", "mail"], ["nav.chat", "/chat", "message"]] as const satisfies readonly (readonly [string, string, string])[];

/** Shows the places on the icon and opens the one tapped (also the one that launched the app). Returns what stops listening. */
export function startQuickActions(): () => void {
  const ios = osName() === "ios";
  void QuickActions.isSupported().then((ok) => void (ok && QuickActions.setItems(PLACES.map(([key, path, icon]) => ({ id: path, title: t(key), params: { path }, icon: ios ? icon : `place_${path.slice(1)}` })))), () => undefined);
  const go = (a?: QuickActions.Action | null) => {
    const path = a?.params?.path;
    if (typeof path === "string" && PLACES.some((p) => p[1] === path)) void import("../../src/shell/commands").then((m) => m.COMMANDS.find((c) => c.id === "open")!.run({ path }));
  };
  go(QuickActions.initial);
  const sub = QuickActions.addListener(go);
  return () => sub.remove();
}
