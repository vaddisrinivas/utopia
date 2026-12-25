// An app's items in the system's search (ADR 0169): off until its switch is on. One pass works out what the index should hold from the
// library as it is now and replaces the whole set when that changed, so every way out (switched off, row deleted, reset, locked, revoked,
// removed, restored, synced, hidden by a mode) is the same few lines. Loaded only when a switch is, or was, on.
import { AppState, Linking } from "react-native";
import { library } from "@utopia/device/device";
import { lockedApp } from "@utopia/device/lock";
import { workOf } from "@utopia/net/manage";
import { onRules } from "@utopia/net/rules";
import { onMode, shownApps } from "@utopia/device/modes";
import { onAccess } from "@utopia/runtime/perms";
import { indexApp, osItems, type OSItem } from "@utopia/runtime/search";
import { isLocked } from "@utopia/runtime/shut";
import { isGameApp } from "@utopia/spec/gameEntry";
import { onLocks } from "@utopia/sync/applock";
import { desktop } from "@utopia/sync/desktop";
import { osSearchAvailable, phoneFind, registerOSIndexer, replaceOSIndex, savePhoneFind } from "@utopia/sync/osSearch";
import { link } from "@utopia/util/brand";
import { listen } from "@utopia/util/changes";
import { shaHex } from "@utopia/util/hash";
import { isObj } from "@utopia/util/obj";
import { driver } from "./deviceModule";
import { log } from "@utopia/net/log";

/** Rows of one app (the newest), rows in all (the Mac op's cap), characters of a value. */
const PER_APP = 1000, IN_ALL = 5000, TEXT = 120;
// A field or list named like a secret, and a value that looks like a key or a link that carries one: neither leaves the app.
const SECRET_WORD = /^(pass|password|passwords|passwd|passcode|passphrase|secret|secrets|token|tokens|pin|cvv|cvc|iban|otp|code|codes|key|keys|seed|recovery|credential|credentials)$/;
const SECRET_NAME = /apikey|privatekey|accesskey|cardnumber|cardno|accountnumber|accountno|seedphrase/;
const SECRET_VALUE = /\b(sk|rk|pk)[-_][\w-]{16,}|\bgh[pousr]_\w{20,}|\bgithub_pat_\w{20,}|\bAKIA[A-Z0-9]{16}\b|\bAIza[\w-]{30,}|\beyJ[\w-]{10,}\.[\w-]+\.|\bnsec1[a-z0-9]{50,}|PRIVATE KEY-----|:\/\/(share|sync|code|live)\b/;
const secretName = (n: string) => {
  const words = n.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z]+/);
  return words.some((w) => SECRET_WORD.test(w)) || SECRET_NAME.test(words.join(""));
};
const plain = (row: unknown) => !isObj(row) ? row : Object.fromEntries(Object.entries(row).flatMap(([k, v]) => {
  if (k === "id") return [[k, v]];
  if (secretName(k) || (typeof v === "string" && (SECRET_VALUE.test(v) || /^(data|blob|file|content|media):/.test(v)))) return [];
  return [[k, typeof v === "string" ? v.slice(0, TEXT) : v]];
}));
/** The newest `max` rows over the app's lists, cleaned: a huge app costs no more than a small one past this. */
const newest = (data: Record<string, unknown>, max: number) => Object.fromEntries(Object.entries(data).flatMap(([key, rows]) => {
  if (!Array.isArray(rows) || max <= 0 || secretName(key)) return [];
  const take = rows.slice(-max);
  max -= take.length;
  return [[key, take.map(plain)]];
}));

function wanted(on: string[]): OSItem[] {
  const out: OSItem[] = [], one = lockedApp();
  for (const app of shownApps(library.all())) {
    const id = app.utopia.id;
    if (out.length >= IN_ALL || !on.includes(id) || (one && one !== id) || !library.granted(id) || isLocked(id) || workOf(id) || isGameApp(id)) continue;
    const items = osItems(indexApp(app, newest(library.data(id) ?? {}, Math.min(PER_APP, IN_ALL - out.length)))); // never the sample data an app starts with
    out.push(...items.map((i) => ({ ...i, title: i.title.slice(0, TEXT), subtitle: i.subtitle.slice(0, TEXT) })));
  }
  return out;
}

let fresh = true, busy: Promise<unknown> = Promise.resolve();
async function pass() {
  if (!osSearchAvailable()) await desktop(); // the Mac app registers its indexer when it first answers
  if (!osSearchAvailable()) return;
  const was = phoneFind(), items = wanted(was.on), mark = items.length ? shaHex(new TextEncoder().encode(JSON.stringify(items))) : "";
  if (mark === (was.held ?? "") && !(fresh && mark)) return savePhoneFind(was);
  savePhoneFind({ on: was.on, held: "?" }); // a stop from here on leaves it to be done again
  const done = await replaceOSIndex(items);
  if (done) fresh = false;
  savePhoneFind({ on: phoneFind().on, held: done ? mark : "?" });
}
/** Brings the system's index in line, one pass at a time. */
export const syncPhoneSearch = () => (busy = busy.then(pass).catch((e: unknown) => log("", "sync", `phone search not updated: ${String(e)}`)));

/** A tapped result: only an app's own link, opened like any link, so a lock, one-app mode or a removed app is handled there. */
export const openFound = (url?: string | null) => void (url?.startsWith(link("app/")) && Linking.openURL(url).catch(() => undefined));

/** A removed app's switch goes with it: another file on its id starts off. */
const prune = () => {
  const now = phoneFind(), ids = library.ids(), on = now.on.filter((id) => ids.includes(id));
  if (on.length !== now.on.length) savePhoneFind({ ...now, on });
};

let stop: (() => void) | null = null;
/** Follows every change while a switch is on. Calling it again changes nothing. */
export function startPhoneSearch() {
  if (stop) return stop;
  fresh = true; // the system drops entries on its own: hand them over again once per start
  const native = driver.device(), taps: { remove(): void }[] = [];
  if (native?.searchSet) {
    registerOSIndexer({ set: (items) => native.searchSet!(JSON.stringify(items)) });
    const tap = () => openFound(native.searchTap?.());
    if (native.addListener) taps.push(native.addListener("searchTap", tap));
    tap(); // the tap that started Utopia
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  const now = () => (clearTimeout(timer), (timer = undefined), void syncPhoneSearch());
  const soon = () => void (timer ??= setTimeout(now, 1000)); // a burst of saves is one pass
  const offs = [
    library.onChange((c) => (c.why === "list" ? (prune(), now()) : soon())),
    onLocks(now), onAccess(now), onMode(now), onRules(now), listen(soon), // `tell`: a restore, an import, an undo
  ];
  const away = AppState.addEventListener?.("change", (s) => void (s !== "active" && timer && now()));
  void syncPhoneSearch();
  return (stop = () => (offs.forEach((off) => off()), away?.remove(), taps.forEach((t) => t.remove()), clearTimeout(timer), void (stop = null)));
}

export async function setPhoneFind(id: string, on: boolean) {
  const now = phoneFind();
  savePhoneFind({ ...now, on: [...now.on.filter((x) => x !== id), ...(on ? [id] : [])] });
  startPhoneSearch();
  await syncPhoneSearch();
}
