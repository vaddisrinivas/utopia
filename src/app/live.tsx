import { Stack } from "expo-router";
import { AppPage } from "@utopia/core/AppView";
import { SysApp } from "../shell/sys";
import { w } from "../shell/strings/localize";

/** Live play on the TV (ADR 0032, 0034), a system app (apps/system/live.utopia.json): the room's QR and code, who is in, phones as the remote. */
export default function Live() {
  return <><Stack.Screen options={{ title: w("Live play") }} /><AppPage><SysApp id="live" /></AppPage></>;
}
