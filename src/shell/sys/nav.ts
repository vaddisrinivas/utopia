// Shared capability `nav`: opening Utopia's own screens. No other imports, so any system app can load it first.
import { router } from "expo-router";
import { ops } from "../capabilities";

ops("nav", {
  go: ["Open a screen of Utopia by its route (/inbox, /settings, /app/<id>/settings, /discover)", "to:string", (a) => void router.push(String(a.to) as never)],
  back: ["Go back, else open the route (home if none)", "to?:string", (a) => void (router.canGoBack() ? router.back() : router.replace(String(a.to ?? "/") as never))],
  home: ["Go to Home, replacing this screen", "", () => void router.replace("/")],
  close: ["Close the screens over the app you came from, else open the route (home if none)", "to?:string", (a) => void (router.canDismiss() ? router.dismissAll() : router.replace(String(a.to ?? "/") as never))],
});
