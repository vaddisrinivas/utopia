// Whose pictures a Map may load, and the question under one that may not yet. A map's pictures come from openstreetmap.org, whose server then sees which area is shown, so an
// app that doesn't list that address asks the person first: for that app, on this device, until they take it back or remove the app. The app itself gains nothing: only Map uses the yes.
import { useContext, useSyncExternalStore } from "react";
import { Pressable, Text, View } from "react-native";
import { WidgetHost } from "@utopia/core/embed";
import { KitBridge } from "@utopia/core/kit";
import { InWidget } from "@utopia/core/look";
import { library } from "@utopia/device/device";
import { Maps, TILES } from "@utopia/kit/components/standard";
import { hostAllowed } from "@utopia/net/egress";
import { accessChanged, onAccess } from "@utopia/runtime/perms";
import { isShut } from "@utopia/runtime/shut";
import { theme } from "@utopia/theme/theme";
import { isWeb } from "@utopia/util/platform";
import { ls } from "@utopia/util/store";
import { w } from "../shell/strings/localize";

const key = (id: string) => `utopia:mapyes:${id}`;
/** The apps that run on their own page. A preview, a demo and a widget are not in it, so they never ask. */
const running = new WeakMap<object, string>();
/** The app `id` runs on its own page as `rt`: its maps may ask. */
export const mapsMayAsk = (rt: object, id: string) => void running.set(rt, id);
/** yes, not yet, or null where nobody is asked: an app shared with others, one that is locked now, or where this device's manager doesn't allow the address. */
const said = (id: string | undefined) => (!id || library.shareOf(id) || isShut(id) || !hostAllowed(TILES, id) ? null : ls().getItem(key(id)) === "1");
const say = (id: string, yes: boolean) => { if (yes) ls().setItem(key(id), "1"); else ls().removeItem(key(id)); accessChanged(); };
/** The tile server wants to know who asks: a phone sends Utopia's name, a browser its page. A desktop app has only the name in its engine's own line, which an older one, and the one for Windows and Linux, lacks. */
const named = () => { const win = globalThis as { utopiaMac?: unknown; utopiaDesktop?: unknown }; return !isWeb() || !(win.utopiaMac ?? win.utopiaDesktop) || /\bUtopia\//.test(globalThis.navigator?.userAgent ?? ""); };

/** Under the map, not on it: a screen reader and a remote reach a button beside the map's own tap, and no pin is hidden. */
const Question = ({ id, yes }: { id: string; yes: boolean }) => (
  <View style={{ gap: theme.space(1), paddingTop: theme.space(2), alignItems: "flex-start" }}>
    {yes ? null : <Text style={{ color: theme.color.text, fontSize: theme.size.md }}>{w("The map's pictures come from openstreetmap.org, which then sees the area shown.")}</Text>}
    <Pressable role="button" onPress={() => say(id, !yes)} style={{ minHeight: theme.minTarget, justifyContent: "center" }}>
      <Text style={{ color: theme.color.text, fontSize: theme.size.md, fontWeight: "600", textDecorationLine: "underline" }}>{yes ? w("Hide the map") : w("Show the map")}</Text>
    </Pressable>
  </View>
);

Maps.useMap = (listed) => {
  const rt = useContext(KitBridge) as { pkg?: { utopia: { id: string } } } | null, host = useContext(WidgetHost), widget = useContext(InWidget);
  const own = !widget && !host.startsWith("preview-") && host === (rt?.pkg?.utopia.id ?? host), id = own && !listed && rt ? running.get(rt) : undefined; // an app shown inside another has that one's bridge, but its own name
  const yes = useSyncExternalStore(onAccess, () => said(id), () => null);
  if (!named()) return { tiles: false, note: w("The map isn't available in this app. Tap it to see it in the browser.") };
  return { tiles: own && (listed ? hostAllowed(TILES, host) : yes === true), note: w("Map unavailable"), foot: id && yes !== null ? <Question id={id} yes={yes} /> : undefined };
};
