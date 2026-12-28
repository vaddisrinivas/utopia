// On a managed device the system keeps only the name of a workspace's app (ADR 0172): what it was handed before the managing began, or by an older Utopia, is said anew.
// Reminders, widgets, the car's copy and the phone's search do that by themselves (each is written again at the start and when the rules change); alarms, live statuses and delivered notifications don't.
import { log } from "@utopia/net/log";
import { managedApps } from "@utopia/net/manage";
import { onRules } from "@utopia/net/rules";
import { w } from "@utopia/util/say";
import { library } from "@utopia/util/libraryPort";
import { alarmTurn, driver, keep, kept, shownFor } from "./deviceModule";
import { again } from "./live";

const DONE = "utopia:alarmsNamed"; // the alarms that carry the name already

/** The titles of alarms set before. The iPhone sets a second one first and takes the old one away only once the system has the new: refused or stopped at any point, one of them rings, and the rest is done next time. */
async function alarms(apps: string[]) {
  const m = driver.device(), done = kept<string[]>(DONE, []), now: string[] = [];
  if (!m?.alarmName || (!apps.length && !done.length)) return;
  const set = await m.alarmIds();
  for (const app of apps) for (const id of set.filter((i) => i.startsWith(`${app}:`))) if (done.includes(id) || (await alarmTurn(async () => { await m.alarmName!(id, shownFor(app)!); await m.alarmNamed?.(id); }).then(() => true, () => false))) now.push(id);
  keep(DONE, now.length ? now : null);
}
/** Delivered ones still in the notification centre go; the inbox has them. */
async function delivered(apps: string[]) {
  const N = await import("expo-notifications");
  for (const { request: { identifier, content } } of apps.length ? await N.getPresentedNotificationsAsync() : []) {
    const app = String(content.data?.app ?? "");
    if (apps.includes(app) && (content.title !== library.get(app)?.name || ![w("Open it to see"), ""].includes(content.body ?? ""))) await N.dismissNotificationAsync(identifier);
  }
}
let busy: Promise<unknown> = Promise.resolve();
const namesOnly = () => (busy = busy.then(async () => {
  const apps = [...managedApps()], tries = [() => delivered(apps), () => alarms(apps), ...apps.map((a) => () => again(a))];
  for (const f of tries) await f().catch((e: unknown) => log("", "action", `not said anew: ${String(e)}`));
}));
/** At the start, and whenever the rules change. Phones only. */
export const startNames = () => (void namesOnly(), onRules(() => void namesOnly()));
