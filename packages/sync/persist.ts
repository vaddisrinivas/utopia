import { Platform } from "react-native";

/** Web only: ask the browser to keep this site's data when space runs low, once per page load. Safe to call on every save. */
let asked: Promise<boolean> | undefined;
export const keepStorage = (): Promise<boolean> => {
  if (Platform.OS !== "web") return Promise.resolve(false);
  const s = globalThis.navigator?.storage;
  return (asked ??= (s?.persist ? s.persist() : Promise.resolve(false)).catch(() => false));
};
/** For tests: forget that we asked. */
export const resetKeep = () => void (asked = undefined);

/** Is storage kept now, and how much is used of how much the browser allows. `persistent` is null where there is no web storage API (phones: it is on the device). */
export async function storageState(): Promise<{ persistent: boolean | null; used: number | null; quota: number | null }> {
  const s = Platform.OS === "web" ? globalThis.navigator?.storage : undefined;
  if (!s) return { persistent: null, used: null, quota: null };
  const [persistent, est] = await Promise.all([s.persisted?.().catch(() => undefined), s.estimate?.().catch(() => undefined)]);
  return { persistent: persistent ?? null, used: est?.usage ?? null, quota: est?.quota ?? null };
}

export type Env = { web: boolean; ua: string; standalone: boolean; persistent: boolean; dismissed: boolean };
/** Safari itself (not Chrome, Firefox or Edge, which also say Safari, on Mac or on iPhone). */
export const isSafari = (ua: string) => /Safari\//.test(ua) && !/Chrome|Chromium|CriOS|FxiOS|EdgiOS|EdgA|Edg\/|OPR|OPiOS|Android/.test(ua);
/** Safari clears a site's data after 7 days without a visit, in a tab; a Home Screen app and kept storage are exempt. */
export const showKeepNote = (e: Env) => e.web && isSafari(e.ua) && !e.standalone && !e.persistent && !e.dismissed;

export const KEEP_NOTE_KEY = "utopia:keepNoteSeen";
/** Home Screen app: iOS says `navigator.standalone`, others the display mode. */
export const isStandalone = () => (globalThis.navigator as { standalone?: boolean } | undefined)?.standalone === true || !!globalThis.matchMedia?.("(display-mode: standalone)").matches;
