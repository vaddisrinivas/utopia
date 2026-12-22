import { Stack, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo } from "react";
import { View } from "react-native";
import { AppPage } from "@utopia/core/AppView";
import { theme } from "@utopia/theme/theme";
import { bridge } from "../../games/bridge";
import Frame from "../../games/Frame.dom";
import { frameDoc } from "../../games/sandbox";
import { whoAmI } from "../../../packages/device/device";
import { isWeb } from "@utopia/util/platform";
import { SysApp } from "../../shell/sys";
import { w } from "../../shell/strings/localize";
import { allowFor, backendFor, filesOf, gameOf, liveStun } from "../../games/store";
import { relay } from "@utopia/device/relay";

/** The game itself: sealed frame, with the bridge to its own saves, scores and rooms. */
function Player({ id }: { id: string }) {
  const play = useMemo(() => {
    const { entry, files } = filesOf(id); // every file's hash checked again; a change on disk stops it here
    return { doc: frameDoc(entry, files), allow: allowFor(id, entry), be: backendFor(id) };
  }, [id]);
  const call = useMemo(() => bridge(play.be), [play]);
  useEffect(() => () => play.be.flush(), [play]);
  return <Frame doc={play.doc} allow={play.allow} call={call} relay={relay()} name={whoAmI()} stun={liveStun()} colors={theme.color} shell={isWeb() ? `${process.env.EXPO_BASE_URL ?? ""}/game-frame.html` : ""} dom={{ style: { width: "100%", height: "100%" }, scrollEnabled: false, bounces: false }} />;
}

/** /game/<id>: the game's permission screen (a system app, apps/system/game.utopia.json), then the sealed frame once it says Play (`?play=1`). `?url=` is a catalog game's entry. */
export default function Game() {
  const { id, url, play } = useLocalSearchParams<{ id: string; url?: string; play?: string }>();
  if (play) return <View style={{ flex: 1, backgroundColor: "black" }}><Stack.Screen options={{ title: gameOf(id)?.entry.name ?? w("Game") }} /><Player id={id} /></View>;
  return <><Stack.Screen options={{ title: w("Game") }} /><AppPage><SysApp id="game" params={{ id, url: url ?? "" }} /></AppPage></>;
}
