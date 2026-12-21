import { Stack } from "expo-router";
import { AppPage } from "@utopia/core/AppView";
import { SysApp } from "../shell/sys";
import { w } from "../shell/strings/localize";

/** Back seat (ADR 0035), a system app (apps/system/backseat.utopia.json): the home of a car's screen and of a tablet handed to the back of the car. */
export default function BackSeat() {
  return <><Stack.Screen options={{ title: w("Back seat") }} /><AppPage><SysApp id="backseat" /></AppPage></>;
}
