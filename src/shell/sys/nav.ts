// Shared capability `nav`: opening Utopia's own screens. No other imports, so any system app can load it first.
import { router } from "expo-router";
import { ops } from "../capabilities";
import { toast } from "@utopia/core/ui";
import { hand } from "@utopia/util/handed";
import { library, type Listing } from "@utopia/device/device";
import { nm, w } from "../strings/localize";

/** Drop every screen over the first, then replace it with `to`: a fresh start at that route. */
export const reset = (to: string) => (router.canDismiss() && router.dismissAll(), router.replace(to as never));

ops("nav", {
  go: ["Open a screen of Utopia by its route (/inbox, /settings, /app/<id>/settings, /discover)", "to:string q?:string", (a) => void (hand(String(a.q ?? "")), router.push((a.q ? { pathname: String(a.to), params: { q: String(a.q) } } : String(a.to)) as never))], // `q`: a typed line for that screen, any characters (the chat sends it on)
  back: ["Go back, else open the route (home if none)", "to?:string", (a) => void (router.canGoBack() ? router.back() : router.replace(String(a.to ?? "/") as never))],
  home: ["Go to Home, replacing this screen", "", () => void router.replace("/")],
  close: ["Close the screens over the app you came from, else open the route (home if none)", "to?:string", (a) => void (router.canDismiss() ? router.dismissAll() : router.replace(String(a.to ?? "/") as never))],
});

/** Gets the app behind a catalog listing if it isn't installed. */
export const have = async (p: Listing) => void (library.get(p.utopia.id) || library.install(await library.fetchApp(p), undefined, true));
/** Opens a listing's app, getting it first; a failure is toasted. */
export const getAndOpen = async (p: Listing) => {
  try { await have(p); router.push({ pathname: "/app/[id]", params: { id: p.utopia.id } }); } catch (e) { toast(w("Couldn't get {name}: {p2}", { name: nm(p), p2: String((e as Error).message).split("\n")[0] })); }
};
