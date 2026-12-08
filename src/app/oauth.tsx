import { router, useLocalSearchParams } from "expo-router";
import { useEffect } from "react";
import { Platform } from "react-native";
import { Muted } from "../renderer/ui";
import { oauthBack } from "../utopia/oauth";

/** `/oauth?code=…&state=…`: a service's sign-in page sends you back here (utopia://oauth on phones). Hands the code to Settings → Connections, then goes away. */
export default function OAuthBack() {
  const { code, state, error, error_description } = useLocalSearchParams<{ code?: string; state?: string; error?: string; error_description?: string }>();
  useEffect(() => {
    oauthBack({ code, state, error, error_description });
    if (Platform.OS === "web") globalThis.close(); // the popup: Settings is in the window that opened it (a tab you opened yourself stays, and goes on below)
    if (Platform.OS !== "web" && router.canGoBack()) router.back();
    else router.replace("/settings/connections" as never);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return <Muted>Signing in… you can close this window.</Muted>;
}
