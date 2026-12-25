// Tapping a push (N7): a push the runner sent can carry `data.link` (a P8 action link, utopia://run/<app>/<action>?k=v or
// <web host>/run/…) or `data.open` (an app id to open). Opening just navigates. Running an action goes through runlink.ts, so
// the consent is the SAME one links already have: the per-app "Links can run actions" switch (off until you say so), the
// once-per-action question, and the one-app lock — this adds no new way in. Phones only; the web/Mac show notifications their own way.
import { readJson, writeJson } from "@utopia/util/store";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { refuse, runFromLink, runLink, type RunLink } from "@utopia/runtime/runlink";

/** A tap on the notification itself, not one of its buttons (expo-notifications' DEFAULT_ACTION_IDENTIFIER). */
const DEFAULT = "expo.modules.notifications.actions.DEFAULT";

/** Pulls the app/action/query out of a push's `data.link`, however it's written; null when it isn't a /run/ link. */
export function linkToRun(link: unknown): RunLink | null {
  if (typeof link !== "string" || !link) return null;
  try {
    const u = new URL(link.replace(/^utopia:\/\//, "https://utopia.invalid/"));
    const m = /^\/run\/(.+)$/.exec(u.pathname);
    if (!m) return null;
    const query: Record<string, string> = {};
    u.searchParams.forEach((v, k) => (query[k] = v));
    return runLink(m[1].split("/").map(decodeURIComponent), query);
  } catch {
    return null;
  }
}

/** False once this response was taken before: the OS hands the last one over again after Utopia reloads itself. */
export function firstTime(who: "button" | "tap", r: Notifications.NotificationResponse) {
  const at = `utopia:answered:${who}`, k = `${r.notification.request.identifier}/${r.actionIdentifier}/${r.notification.date}`;
  const done = readJson<string[]>(at, []);
  if (done.includes(k)) return false;
  writeJson(at, [...done.slice(-19), k]);
  return true;
}
/** What a tapped push asks for: open an app, and/or run an action link (only if its own consent lets it). */
export type PushTap = { open?: string; run?: RunLink };
const tapOf = (data: unknown): PushTap => {
  const d = (data ?? {}) as { open?: unknown; link?: unknown };
  return { open: typeof d.open === "string" ? d.open : undefined, run: linkToRun(d.link) ?? undefined };
};

/**
 * Wire this where the app starts (next to startReminders): it handles a push tapped while open and the one that cold-started the
 * app. `open(appId)` navigates to an app; an action link runs only when runlink's consent allows it (off by default), and `onRun`
 * hears the result (to toast "say yes first" or an error). Returns an unsubscribe. Off-device (web/Mac/Windows) it does nothing.
 */
export function startPushTaps(open: (appId: string) => void, onRun?: (r: { ok: boolean; text?: string }) => void) {
  if (Platform.OS === "web") return () => undefined;
  const handle = async (data: unknown) => {
    const tap = tapOf(data);
    if (tap.open) open(tap.open);
    if (tap.run) {
      if (refuse(tap.run) !== "") open(tap.run.app); // consent not given: open the app instead, where the switch/question live
      else {
        const ran = await runFromLink(tap.run); // consent already given; a tap never grants it
        onRun?.(ran);
      }
    }
  };
  const tapped = (r: Notifications.NotificationResponse | null) => void (r && [undefined, DEFAULT].includes(r.actionIdentifier) && firstTime("tap", r) && handle(r.notification.request.content.data)); // a button: reminders.ts
  void Notifications.getLastNotificationResponseAsync().then(tapped);
  const sub = Notifications.addNotificationResponseReceivedListener(tapped);
  return () => sub.remove();
}
