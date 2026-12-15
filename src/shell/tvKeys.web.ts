// A remote on the web (docs/decisions/0034-tv.md): arrows move focus to the nearest control that way, Back goes back, a held Select (or Menu) opens the focused item's menu.
// Only on a TV (`isTV`), so a desktop's arrows keep scrolling. A phone acting as the remote calls `tvKey` with the same seven keys.
import { router } from "expo-router";
import type { ReactNode } from "react";
import { theme } from "../renderer/theme";
import { isTV, nearest, type TvKey } from "../../packages/device/tv";

const CAN = 'a[href],button,input,textarea,select,[tabindex]:not([tabindex="-1"]),[role="button"],[role="link"],[role="tab"],[role="switch"],[role="checkbox"],[role="radio"]';
const typing = (e: Element | null) => !!e && /^(INPUT|TEXTAREA)$/.test(e.tagName);
/** What a remote can reach: visible, enabled controls, only those in the open sheet when one is open. */
const reachable = (): HTMLElement[] => {
  const sheets = document.querySelectorAll('[aria-modal="true"]'), root = sheets[sheets.length - 1] ?? document.body;
  return [...root.querySelectorAll<HTMLElement>(CAN)].filter((el) => {
    if ((el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true" || el.getAttribute("tabindex") === "-1" || el.closest('[aria-hidden="true"],[inert]')) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
  });
};
const put = (el: HTMLElement) => (el.focus({ preventScroll: true }), el.scrollIntoView({ block: "nearest", inline: "nearest" }));
const box = (el: Element) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; };

const move = (dir: "up" | "down" | "left" | "right") => {
  const all = reachable(), here = document.activeElement as HTMLElement | null, on = here && all.includes(here) ? here : null;
  if (!on) return void (all[0] && put(all[0]));
  const rest = all.filter((e) => e !== on && !on.contains(e) && !e.contains(on)), i = nearest(box(on), rest.map(box), dir);
  if (i >= 0) put(rest[i]);
  else if (dir === "up" || dir === "down") { // nothing that way: the page itself scrolls a little
    const s = document.scrollingElement; s?.scrollBy({ top: dir === "up" ? -200 : 200 });
  }
};
const key = (el: Element, k: string, type: "keydown" | "keyup" = "keydown") => el.dispatchEvent(new KeyboardEvent(type, { key: k, bubbles: true, cancelable: true }));

/** One remote key, as a real remote or a phone sends it. */
export function tvKey(k: TvKey) {
  const at = document.activeElement ?? document.body;
  if (k === "ok") (at as HTMLElement).click();
  else if (k === "menu") key(at, "ContextMenu"); // what `held` (src/renderer/ui.tsx) opens its menu on
  else if (k === "back") { // a sheet takes its own Escape (React Native's Modal closes on its keyup); with none open, the screen goes back
    const s = document.querySelectorAll('[aria-modal="true"]'), top = s[s.length - 1];
    if (top) key(top.contains(at) ? at : top.querySelector("*") ?? top, "Escape", "keyup");
    else if (router.canGoBack()) router.back();
  }
  else move(k);
}

const ARROWS: Record<string, "up" | "down" | "left" | "right"> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };
const BACKS = ["Backspace", "BrowserBack", "GoBack", "XF86Back"]; // Escape is Settings' own (shell/keys.web.ts)
/** Starts listening (on a TV only); returns a stop function. */
/** The web has no focus guide: the screen as it is. */
export const TVRoot = ({ children }: { children: ReactNode }): ReactNode => children;

export function installTV() {
  const ring = document.createElement("style"); // a ring where the keyboard is, never after a click or a tap (:focus-visible), in the accent
  ring.textContent = `:focus:not(:focus-visible){outline:none}:focus-visible{outline:${theme.focus.ring}px solid ${theme.color.accent};outline-offset:${theme.focus.offset}px}`;
  document.head.append(ring);
  if (!isTV()) return () => ring.remove();
  const root = document.documentElement;
  root.dataset.tv = "1";
  const css = document.createElement("style");
  css.textContent = `[data-tv] :focus{outline:${theme.focus.ring}px solid ${theme.color.accent};outline-offset:${theme.focus.offset}px;border-radius:${theme.round.md}px;transform:scale(${theme.focus.scale});z-index:2;transition:transform ${theme.motion.fast}ms ${theme.motion.easing}}[data-tv] *{scrollbar-width:none}`; // every focusable: a ring and a lift, from the tokens
  document.head.append(css);
  let held = 0, menu = false;
  const down = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    const dir = ARROWS[e.key];
    if (dir && !(typing(e.target as Element) && (dir === "left" || dir === "right"))) return e.preventDefault(), move(dir);
    if (BACKS.includes(e.key) && !typing(e.target as Element)) return e.preventDefault(), tvKey("back");
    if (e.key === "Enter" && !typing(e.target as Element)) { // a held Select is a long press
      if (!e.repeat) (held = Date.now()), (menu = false);
      else if (!menu && Date.now() - held > 600) (menu = true), key(e.target as Element, "ContextMenu");
      if (menu) e.preventDefault();
    }
  };
  const up = (e: KeyboardEvent) => { if (e.key === "Enter" && menu) (menu = false), e.preventDefault(); }; // the long press already did its thing: Select's release must not press too
  window.addEventListener("keydown", down, true);
  window.addEventListener("keyup", up, true);
  // a new screen, or a sheet that just opened, leaves focus where it was or nowhere: the first control gets it (a screen may name it, data-tv-first)
  const timer = setInterval(() => {
    const a = document.activeElement, sheets = document.querySelectorAll('[aria-modal="true"]'), sheet = sheets[sheets.length - 1];
    if (a && a !== document.body && a.isConnected && !(sheet && !sheet.contains(a))) return;
    const all = reachable(), f = all.find((e) => e.hasAttribute("data-tv-first")) ?? all.find((e) => !typing(e));
    if (f) put(f);
  }, 400);
  return () => (window.removeEventListener("keydown", down, true), window.removeEventListener("keyup", up, true), clearInterval(timer), css.remove(), ring.remove(), delete root.dataset.tv);
}
