import { router } from "expo-router";
import { maybeCompleteAuthSession } from "expo-web-browser";
import { Platform } from "react-native";
import { provide, system } from "../capabilities";
import { lazyApp } from "./kit";
const app = lazyApp("oauth");

/** `/oauth?code=…&state=…`: a service's sign-in page sends you back here (utopia://oauth on phones). On the web, expo-auth-session in the window that opened this popup takes the answer and the popup closes; elsewhere it returns to where you were. */
provide("oauth", "Finishes a sign-in that came back to Utopia (it has no data of its own)", () => ({}), {
  warm: () => {
    if (Platform.OS === "web" && maybeCompleteAuthSession().type === "success") return; // the popup: Settings is in the window that opened it
    if (Platform.OS !== "web" && router.canGoBack()) router.back();
    else router.replace("/settings/connections" as never);
  },
});
export const oauth = system("oauth", app);
