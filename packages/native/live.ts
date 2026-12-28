// A status for something under way, always in view (natives liveStart, liveUpdate, liveEnd): a timer, a delivery, a workout. iPhone: a Live Activity on the lock screen and in the Dynamic Island
// (expo-widgets, drawn by liveLayout.ios.tsx). Android: one quiet notification that stays. Web: a notification while the page is open.
import { locale, UserError, w } from "@utopia/util/say";
import { isAndroid, isIOS } from "@utopia/util/platform";
import type { Call } from "./registry";
import { keep, kept, shownFor } from "./deviceModule";
import { appMistake } from "./appMistake";

export type Live = { title: string; body: string; progress?: number; until?: number };
/** The arguments as what to show: a title, a line, how far (0 to 1) and when it ends (ms). What isn't given stays as it was. */
export function liveContent(a: Record<string, unknown>, prev?: Live): Live {
  const title = String(a.title ?? prev?.title ?? "").trim();
  if (!title) throw appMistake("liveStart needs a title");
  const p = a.progress ?? prev?.progress, u = a.until ?? prev?.until, until = u === undefined ? NaN : typeof u === "number" ? u : Date.parse(String(u));
  return { title, body: String(a.body ?? prev?.body ?? ""), ...(p !== undefined && { progress: Math.min(1, Math.max(0, Number(p) || 0)) }), ...(Number.isFinite(until) && { until }) };
}
/** The line under the title: the text, how far, and when it ends. */
export const liveLine = (l: Live) => [l.body, l.progress === undefined ? "" : `${Math.round(l.progress * 100)}%`, l.until ? w("until {time}", { time: new Date(l.until).toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit" }) }) : ""].filter(Boolean).join(" · ");

type Shown = { act?: string; update(l: Live): Promise<unknown>; end(): Promise<unknown> };
type Kept = Live & { act?: string }; // an iPhone's own id of it, to find it by after a restart (ADR 0183)
const here = new Map<string, Shown>(), KEY = (app: string) => `utopia:live:${app}`; // what is on, by id: it outlives a restart of Utopia
const CHANNEL = "utopia-live", tagOf = (app: string, id: string) => `${app}:${id}`;

const worker = () => navigator.serviceWorker?.getRegistration().catch(() => undefined); // Android Chrome refuses `new Notification`
/** Closes what the page's worker shows under this tag, also from before the page was loaded again. */
const shut = async (tag: string) => (await (await worker())?.getNotifications({ tag }))?.forEach((x) => x.close());
/** An iPhone's from before Utopia was restarted, by its id. */
const running = async (act?: string) => (act && isIOS() ? (await import("./liveLayout")).liveFactory()?.getInstances().find((x) => x.getId() === act) : undefined);

async function show(app: string, id: string, l: Live, was?: string): Promise<Shown> {
  const tag = tagOf(app, id), said = (n: Live, hidden = shownFor(app)) => (hidden ? { title: hidden, line: "" } : { title: n.title, line: liveLine(n), ...(n.progress !== undefined && { progress: n.progress }) });
  if (isIOS()) {
    const f = (await import("./liveLayout")).liveFactory();
    if (!f) throw new UserError("A live status isn't available in this Utopia build");
    const old = await running(was), act = old ?? f.start(said(l));
    await old?.update(said(l));
    return { act: act.getId(), update: (n) => act.update(said(n)), end: () => act.end("immediate") };
  }
  if (isAndroid()) {
    const N = await import("expo-notifications");
    if (!(await N.requestPermissionsAsync()).granted) throw new UserError("Notifications are turned off for Utopia in Settings");
    await N.setNotificationChannelAsync(CHANNEL, { name: w("Live status"), importance: N.AndroidImportance.LOW });
    const put = (n: Live) => N.scheduleNotificationAsync({ identifier: tag, content: { title: said(n).title, body: said(n).line, sticky: true, autoDismiss: false, data: { app } }, trigger: { channelId: CHANNEL } });
    await put(l);
    return { update: put, end: () => N.dismissNotificationAsync(tag) };
  }
  const Note = globalThis.Notification as typeof Notification | undefined;
  if (!Note) throw new UserError("This browser can't show a live status");
  if (Note.permission !== "granted" && (await Note.requestPermission()) !== "granted") throw new UserError("Notifications are turned off for this page in your browser");
  const reg = await worker();
  let n: Notification | undefined;
  const put = async (x: Live) => { const opts = { body: said(x).line, tag, silent: true }; if (reg) await reg.showNotification(said(x).title, opts); else n = new Note(said(x).title, opts); };
  await put(l);
  return { update: put, end: async () => (reg ? shut(tag) : n?.close()) };
}
/** Ends one, also one from before Utopia was restarted. */
async function end(app: string, id: string): Promise<boolean> {
  const all = kept<Record<string, Kept>>(KEY(app), {}), was = id in all, act = all[id]?.act, s = here.get(tagOf(app, id));
  delete all[id];
  keep(KEY(app), Object.keys(all).length ? all : null);
  here.delete(tagOf(app, id));
  if (s) await s.end();
  else if (was && isAndroid()) await (await import("expo-notifications")).dismissNotificationAsync(tagOf(app, id));
  else if (isIOS()) await (await running(act))?.end("immediate");
  else if (was) await shut(tagOf(app, id));
  return was;
}
async function put(app: string, id: string, l: Live, fresh: boolean) {
  const tag = tagOf(app, id), on = fresh ? undefined : here.get(tag), now = on ?? (await show(app, id, l, kept<Record<string, Kept>>(KEY(app), {})[id]?.act));
  if (on) await on.update(l);
  here.set(tag, now);
  keep(KEY(app), { ...kept(KEY(app), {}), [id]: { ...l, ...(now.act && { act: now.act }) } });
}
const idOf = (c: Call) => String(c.a.id || "live");
export const ops = {
  /** Starts one (the same id replaces it) → its id. */
  liveStart: async (c: Call) => { const l = liveContent(c.a); await end(c.app, idOf(c)); await put(c.app, idOf(c), l, true); return idOf(c); },
  liveUpdate: async (c: Call) => {
    const was = kept<Record<string, Live>>(KEY(c.app), {})[idOf(c)];
    if (!was) throw new UserError("That live status isn't running: start it first");
    await put(c.app, idOf(c), liveContent(c.a, was), false);
    return true;
  },
  liveEnd: (c: Call) => end(c.app, idOf(c)),
};
/** What is on is said again, as it may be said now. */
export const again = async (app: string) => { for (const [id, { act, ...l }] of Object.entries(kept<Record<string, Kept>>(KEY(app), {}))) if (isAndroid() || here.has(tagOf(app, id)) || (await running(act))) await put(app, id, l, false); };
export const forget = async (app: string) => { for (const id of Object.keys(kept(KEY(app), {}))) await end(app, id); };
