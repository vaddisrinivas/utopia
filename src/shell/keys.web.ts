import { w } from "./strings/localize";
import { router } from "expo-router";
import { lockedApp } from "@utopia/device/lock";
import { soloApp } from "@utopia/device/solo";
import { railIds } from "./Folders";
import { composing } from "@utopia/core/ime";

type Nav = { userAgentData?: { platform?: string } };
const mac = () => /mac|iphone|ipad/i.test((navigator as Nav).userAgentData?.platform ?? navigator.platform ?? "");
/** Something on screen takes this Escape itself: an open sheet, side panel or menu, or the suggestions under the field being typed in. */
const taken = (t: EventTarget | null) => !!document.querySelector('[aria-modal="true"], [data-escape]') || (t as Element | null)?.matches?.('[role="combobox"][aria-expanded="true"]');
const typing = (t: EventTarget | null) => { const e = t as HTMLElement | null; return !!e && (/^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName) || e.isContentEditable); };
/** App to app swaps, like the sidebar does, so old ones don't pile up. */
const open = (id: string) => (globalThis.location.pathname.startsWith("/app/") ? router.replace : router.push)(`/app/${id}` as never);

/** Cmd (Mac) or Ctrl: K search, comma Settings, 1-9 the sidebar's first nine apps; Escape goes back. Never while typing in a field, except Escape and K. Off in one-app mode and while shown as one app (an open sheet still takes Escape itself). */
export function installKeys() {
  const seen = new WeakSet<Event>();
  const on = (e: KeyboardEvent) => {
    if (seen.has(e)) return;
    seen.add(e);
    if (e.defaultPrevented || composing(e) || lockedApp() || soloApp()) return; // an IME owns Escape/Enter while composing
    if (e.key === "Escape") return void (!e.metaKey && !e.ctrlKey && !e.altKey && !taken(e.target) && router.canGoBack() && ((document.activeElement as HTMLElement | null)?.blur?.(), router.back())); // an open sheet or menu takes Escape itself; the field loses focus first (Firefox keeps it on a removed field, which then swallows keys)
    if ((typing(e.target) && e.key.toLowerCase() !== "k") || e.altKey || e.shiftKey || (mac() ? !e.metaKey || e.ctrlKey : !e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase(), id = /^[1-9]$/.test(k) ? railIds()[+k - 1] : undefined;
    if (k === "k") globalThis.location.pathname !== "/find" && router.push("/find"); // the one box, from a field too (Firefox keeps focus in a field that just closed)
    else if (k === ",") router.push("/settings");
    else if (id) open(id);
    else return;
    e.preventDefault();
  };
  const first = (e: KeyboardEvent) => e.key === "Escape" && typing(e.target) && on(e); // a text field's own keydown stops here before it bubbles: Escape in one is caught on the way down
  window.addEventListener("keydown", first, true);
  window.addEventListener("keydown", on);
  return () => (window.removeEventListener("keydown", first, true), window.removeEventListener("keydown", on));
}

/** For Settings. */
export const shortcuts = (): [string, string][] => {
  const m = mac() ? "⌘" : "Ctrl+";
  return [[`${m}K`, w("Search")], [`${m},`, w("Settings")], [`${m}1 to ${m}9`, w("The first nine apps in the sidebar")], ["Esc", w("Go back")]];
};
