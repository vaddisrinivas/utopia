import { Linking } from "react-native";
import { UserError, inWords } from "./say";
import { toast } from "./toast";

/** Hands a link to another app. Where nothing takes it (a tablet can't call, a phone without a mail app) it says so: the button would seem dead. */
export const openOut = async (url: string) => {
  try { await Linking.openURL(url); } catch { throw new UserError("Nothing on this device can open that"); } // error-ok: the system's own words name the link, not what to do
};
/** The same for a tap nobody waits for. */
export const tapOut = (url: string) => void openOut(url).catch((e: unknown) => toast(inWords(e)));
