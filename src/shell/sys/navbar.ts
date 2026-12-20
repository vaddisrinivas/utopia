// Navigation as a system app (apps/system/nav.utopia.json): the sidebar of a tablet or desktop and the tab bar of a phone are drawn by the renderer from what this
// provides at /$sys/navbar; which of them shows, by window class, is declared in that file (NavSlot reads it). The long-press / right-click menu is the appframe system app's.
import { router } from "expo-router";
import app from "../../../apps/system/nav.utopia.json";
import { hiddenRoute } from "../../../packages/device/bundle";
import { library } from "../../../packages/device/device";
import { opened, toggleOpen } from "../../../packages/device/home";
import { lockedApp } from "../../../packages/device/lock";
import { shellOpen, soloLive } from "../../../packages/device/solo";
import { isTV } from "../../../packages/device/tv";
import type { UtopiaPackage } from "../../../packages/runtime/package";
import { ops, provide, system } from "../capabilities";
import { ranked, shelve, toolGroup, TOOLS_ID } from "../Folders";
import { shortcuts } from "../keys";
import { t } from "../strings";
import { w } from "../strings/localize";
import { one, tile, type Params } from "./kit";

/** The places the sidebar's foot and the phone's tab bar lead to, in this order: icon, words key, route. One list, so both say the same. */
const PLACES = [["home-outline", "nav.home", "/"], ["magnify", "launch.search", "/find"], ["bell-outline", "nav.inbox", "/inbox"], ["apps", "launch.discover", "/discover"], ["cog-outline", "settings.title", "/settings"]] as const;
const places = () => PLACES.filter(([, , href]) => !hiddenRoute(href));

/** Whether each part may show for this route right now (the window class is the app file's call): not on a TV, not in a locked app, not when Utopia is shown as one app. */
export function allowed(path: string): { side: boolean; bottom: boolean } {
  const id = lockedApp(), one = id ? null : soloLive(library.get), at = !!one && path === `/app/${one}`;
  return { side: !isTV() && !id && (!one || (shellOpen() && !at)), bottom: !isTV() && !id && !one && places().some(([, , href]) => href === path) };
}

let held = { id: "", n: 0 }; // an app whose menu is open (long-press or right-click)
const heard = new Set<() => void>();
export const heldApp = () => held;
export const onHeld = (f: () => void) => (heard.add(f), () => void heard.delete(f));

const state = (p?: Params) => {
  const path = p?.path ?? "/", part = p?.part ?? "side", mark = (on: boolean) => (on ? "accent" : "muted");
  const place = ([icon, label, href]: (typeof PLACES)[number], deep: boolean) => ({ icon, label: t(label), href, on: path === href, tint: mark(path === href || (deep && path.startsWith(`${href}/`))) });
  const row = (a: UtopiaPackage, deep = false, group = "") => {
    const id = a.utopia.id, on = path === `/app/${id}`, item = { id, href: `/app/${id}`, name: a.name, ...tile(a), on, pad: on ? [] : [{}] };
    return { fold: [], group: one(!!group, { text: group }), app: deep ? [] : [item], deep: deep ? [{ app: [item] }] : [] };
  };
  if (part === "bottom") return { side: [], bottom: [{ tabs: places().map((x) => place(x, false)) }] };
  const { shelves, loose } = shelve(ranked()), open = opened(), keys = shortcuts();
  return {
    bottom: [],
    side: [{
      find: { label: t("launch.searchMake"), hint: keys.length ? keys[0][0] : "", keys: keys.length ? (/⌘/.test(keys[0][0]) ? "Meta+K" : "Control+K") : "" },
      homeOn: path === "/", homePad: path === "/" ? [] : [{}], homeLabel: t("nav.home"),
      rows: [
        ...loose.map((a) => row(a)),
        ...shelves.flatMap((f) => {
          const on = open.includes(f.id), here = !on && f.apps.some((id) => path === `/app/${id}`);
          return [
            { fold: [{ pad: [{}], id: f.id, name: f.name, count: String(f.list.length), glyph: on ? "mdi:folder-open-outline" : "mdi:folder-outline", chev: on ? "expand-less" : "expand-more", a11y: w("Folder {name}", { name: f.name }), here }], group: [], app: [], deep: [] },
            ...(on ? f.list.map((a, i) => { const g = f.id === TOOLS_ID ? toolGroup(a.utopia.id) : undefined; return row(a, true, g && g !== (i ? toolGroup(f.list[i - 1].utopia.id) : undefined) ? g : ""); }) : []),
          ];
        }),
      ],
      places: places().slice(2).map((x) => place(x, true)),
    }],
  };
};
provide("navbar", "What the sidebar and the tab bar show: apps and folders, the places, where you are; ?part= side or bottom and ?path=", (p) => state(p) as never);

/** Apps swap in the same slot, so old ones don't pile up; anything else pushes. */
const to = (href: string, path = "") => (path.startsWith("/app/") && href.startsWith("/app/") ? router.replace(href as never) : router.push(href as never));
ops("navbar", {
  open: ["Open a route from the sidebar (an app replaces the app on screen; a place pushes)", "href:string", (a, p) => void (p?.path !== String(a.href) && to(String(a.href), p?.path))],
  tab: ["Open a tab of the phone's bar (replaces the screen)", "href:string", (a, p) => void (p?.path !== String(a.href) && router.replace(String(a.href) as never))],
  hold: ["Open an app's menu (long-press or right-click)", "id:string", (a) => void ((held = { id: String(a.id), n: held.n + 1 }), heard.forEach((f) => f()))],
  fold: ["Open or close a folder of the sidebar (remembered on this device)", "id:string", (a) => void toggleOpen(String(a.id))],
});
export const navbar = system("navbar", app);
