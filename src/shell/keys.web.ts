import { w } from "./strings/localize";
import { router } from "expo-router";
import { lockedApp } from "@utopia/device/lock";
import { soloApp } from "@utopia/device/solo";
import { railIds } from "./Folders";
import { composing } from "@utopia/core/ime";
import { current, toast } from "@utopia/util/toast";

type Nav = { userAgentData?: { platform?: string } };
const mac = () => /mac|iphone|ipad/i.test((navigator as Nav).userAgentData?.platform ?? navigator.platform ?? "");
/** Something on screen takes this Escape itself: an open sheet, side panel or menu, or the suggestions under the field being typed in. */
const taken = (t: EventTarget | null) => !!document.querySelector('[aria-modal="true"], [data-escape]') || (t as Element | null)?.matches?.('[role="combobox"][aria-expanded="true"]');
const mod = (e: KeyboardEvent) => !e.altKey && !e.shiftKey && (mac() ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey);
const typing = (t: EventTarget | null) => { const e = t as HTMLElement | null; return !!e && (/^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName) || e.isContentEditable); };
/** App to app swaps, like the sidebar does, so old ones don't pile up. */
const open = (id: string) => (globalThis.location.pathname.startsWith("/app/") ? router.replace : router.push)(`/app/${id}` as never);

/** Space on a tick box, switch or radio button works it: the web's Pressable answers only Enter there, and Space scrolled the page. */
const space = (e: KeyboardEvent) => {
  const el = e.target as HTMLElement | null;
  if (e.key === " " && !e.defaultPrevented && el?.matches?.(':is([role="checkbox"], [role="switch"], [role="radio"]):not(input)')) (e.preventDefault(), e.repeat || el.click());
};

/** Cmd (Mac) or Ctrl: Z the Undo of the note on screen, K search, comma Settings, 1-9 the sidebar's first nine apps; Escape goes back. Never while typing in a field, except Escape and K. Off in one-app mode and while shown as one app (an open sheet still takes Escape itself). */
export function installKeys() {
  const seen = new WeakSet<Event>();
  const on = (e: KeyboardEvent) => {
    if (seen.has(e)) return;
    seen.add(e);
    if (e.defaultPrevented || composing(e)) return; // an IME owns Escape/Enter while composing
    const undo = e.key.toLowerCase() === "z" && mod(e) && !typing(e.target) ? current()?.undo : undefined; // the note's Undo, without tabbing to it before it goes; in one-app mode too
    if (undo) return void (e.preventDefault(), toast(""), undo());
    if (lockedApp() || soloApp()) return;
    if (e.key === "Escape") return void (!e.metaKey && !e.ctrlKey && !e.altKey && !taken(e.target) && router.canGoBack() && ((document.activeElement as HTMLElement | null)?.blur?.(), router.back())); // an open sheet or menu takes Escape itself; the field loses focus first (Firefox keeps it on a removed field, which then swallows keys)
    if ((typing(e.target) && e.key.toLowerCase() !== "k") || !mod(e)) return;
    const k = e.key.toLowerCase(), id = /^[1-9]$/.test(k) ? railIds()[+k - 1] : undefined;
    if (k === "k") globalThis.location.pathname !== "/find" && router.push("/find"); // the one box, from a field too (Firefox keeps focus in a field that just closed)
    else if (k === ",") router.push("/settings");
    else if (id) open(id);
    else return;
    e.preventDefault();
  };
  const first = (e: KeyboardEvent) => e.key === "Escape" && typing(e.target) && on(e); // a text field's own keydown stops here before it bubbles: Escape in one is caught on the way down
  const go = (e: Event) => { if (!lockedApp() && !soloApp()) (e.preventDefault(), router.navigate((e as CustomEvent<string>).detail as never)); }; // the desktop apps' menus: a new page would lose what is typed on this one
  window.addEventListener("utopia-go", go);
  window.addEventListener("keydown", first, true);
  window.addEventListener("keydown", on);
  window.addEventListener("keydown", space);
  return () => (window.removeEventListener("utopia-go", go), window.removeEventListener("keydown", space), window.removeEventListener("keydown", first, true), window.removeEventListener("keydown", on));
}

/** For Settings. */
export const shortcuts = (): [string, string][] => {
  const m = mac() ? "⌘" : "Ctrl+";
  return [[`${m}K`, w("Search")], [`${m},`, w("Settings")], [`${m}1 to ${m}9`, w("The first nine apps in the sidebar")], [`${m}Z`, w("Undo")], ["Esc", w("Go back")]];
};
