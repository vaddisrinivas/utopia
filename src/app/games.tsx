import { Stack } from "expo-router";
import { AppPage } from "@utopia/core/AppView";
import { SysApp } from "../shell/sys";
import { w } from "../shell/strings/localize";

/** The Games place, a system app (apps/system/games.utopia.json). */
export default function Games() {
  return <><Stack.Screen options={{ title: w("Games") }} /><AppPage><SysApp id="games" /></AppPage></>;
}
