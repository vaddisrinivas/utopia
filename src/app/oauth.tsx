import { router } from "expo-router";
import { maybeCompleteAuthSession } from "expo-web-browser";
import { useEffect } from "react";
import { Platform } from "react-native";
import { Muted } from "../renderer/ui";

import { w } from "../shell/strings/localize";
/** `/oauth?code=…&state=…`: a service's sign-in page sends you back here (utopia://oauth on phones). On the web, expo-auth-session in the window that opened this popup takes the answer and the popup closes. */
export default function OAuthBack() {
  useEffect(() => {
    if (Platform.OS === "web" && maybeCompleteAuthSession().type === "success") return; // the popup: Settings is in the window that opened it
    if (Platform.OS !== "web" && router.canGoBack()) router.back();
    else router.replace("/settings/connections" as never);
  }, []);
  return <Muted>{w("Signing in… you can close this window.")}</Muted>;
}
