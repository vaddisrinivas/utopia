// What no other phone has: that this phone has asked a workspace's group (ADR 0172). Two halves, and only both count. The phone's own module keeps a mark (modules/utopia-device:
// Android's no-backup folder, on an iPhone a folder marked as in no backup), which the system never empties. The mark carries this phone's own number, which lies in the Keychain
// or Keystore for this device only: whether a folder in no backup stays behind when an iPhone is moved straight to a new one, Apple doesn't say. The number alone isn't enough
// either: it outlives removing the app, and comes back when the same phone is put back from its own backup. A full erase drops both (erase.ts).
import { AppState } from "react-native";
import { log } from "@utopia/net/log";
import { heardHere, rulesChanged } from "@utopia/net/rules";
import { secret, setSecret } from "@utopia/net/secrets";
import { newId } from "@utopia/util/id";
import { isWeb } from "@utopia/util/platform";
import { driver } from "./deviceModule";

const seen = new Set<string>(), mark = (ws: string, own: string) => `${encodeURIComponent(ws)}.${own}`;
let waiting = false; // a phone not unlocked since it started: its number can't be read yet
/** This phone's number: "" when it has none, undefined while that can't be read. Then nobody counts as asked, and no new number is made. */
function number() {
  try { return secret("asked", true); } catch {
    if (!waiting) AppState.addEventListener("change", (s) => void (s === "active" && waiting && number() !== undefined && ((waiting = false), rulesChanged())));
    waiting = true;
  }
}
/** Known for this run in any case: the group did answer. What the phone refuses to keep is asked again at the next start. */
function keep(ws: string) {
  seen.add(ws);
  try {
    if (!secret("asked", true)) setSecret("asked", newId(16));
    const own = secret("asked", true);
    if (!own) throw new Error("no number for this phone"); // error-ok: caught and logged two lines on
    driver.device()?.setAsked?.(mark(ws, own));
  } catch (e) { log("", "action", `the group's answer was not kept: ${String(e)}`); }
}
if (isWeb()) heardHere.has = () => true; // a browser, the Mac and a bot: no phone backup
else Object.assign(heardHere, {
  has: (ws: string) => { const own = seen.has(ws) || number(); return own === true || (!!own && !!driver.device()?.asked?.(mark(ws, own)) && !!seen.add(ws)); },
  unsure: () => number() === undefined,
  add: (ws: string) => { if (!heardHere.has(ws)) { keep(ws); rulesChanged(); } },
});
