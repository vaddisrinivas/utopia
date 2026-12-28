// Signed updates, as the app sees them (ADR 0174). The first start after an install: while the shell runs its own copy and no signed
// version has drawn a screen here, nothing runs and the store writes nothing. Phones with updates on; the web, the Mac and a build with updates off have no such wait.
import { reloadAppAsync, requireOptionalNativeModule } from "expo";
import { AppState } from "react-native";
import { waitsWhile } from "@utopia/util/floor";
import { ls } from "@utopia/util/store";
import { timeout } from "@utopia/util/time";

/** The shell number a signed version has drawn a screen for. */
export const FETCHED = "utopia:fetched";
type Native = { isEnabled?: boolean; isEmbeddedLaunch?: boolean; runtimeVersion?: string; updateId?: string };
const updates = () => requireOptionalNativeModule<Native>("ExpoUpdates");
const gate = () => {
  const u = updates();
  return !!u?.isEnabled && !!u.isEmbeddedLaunch && ls()?.getItem(FETCHED) !== u.runtimeVersion;
};

// A version that dies soon after every start (ADR 0174, "Wait before the code runs"): the next start of the same version runs nothing until it has asked for a newer
// one, as a cure would otherwise need longer to arrive than the app lives. No newer one, or no answer: it goes on by itself. It never goes back to an older one.
const UP = "utopia:up", MINUTE = 60_000;
/** Ended well: left by the person, up for a minute, or started again on purpose. */
export const endedWell = () => { if (ls()?.getItem(UP) != null) ls().removeItem(UP); };
let died = false;
if (updates()?.isEnabled && updates()?.updateId) {
  const id = updates()!.updateId!, from = Date.now(), up = () => { ls().setItem(UP, id); setTimeout(endedWell, MINUTE); };
  // Android may say "background" while a person opens it. Work in the background isn't held up, so the question comes once it is in front: the start is then made again, and `asks` tells that one.
  const asks = `${id}?`, was = ls().getItem(UP);
  let unseen = AppState.currentState === "background" && was !== asks; // an iPhone may say "inactive" while it still opens
  if (!gate() && !unseen) { died = was === id || was === asks; up(); }
  AppState.addEventListener("change", (s) => {
    if (s !== "active") return void (unseen || endedWell());
    const again = unseen && was === id && !gate();
    unseen = false;
    if (again) { ls().setItem(UP, asks); return void reloadAppAsync("Ended soon after its last start").catch(() => undefined); }
    if (Date.now() - from < MINUTE && !gate()) up();
  });
}
waitsWhile(() => died || gate());
/** Nothing newer came: the start goes on. */
export const goOn = () => { if (died) endedWell(); died = false; };

/** A screen is drawn: under a downloaded version, the wait is over for this shell. */
export const drawn = () => {
  const u = updates();
  if (u?.isEnabled && !u.isEmbeddedLaunch && u.runtimeVersion) ls().setItem(FETCHED, u.runtimeVersion);
};

const TRIED = "utopia:tried";
/** Takes the newest signed version and starts it. False when there is none to take; by itself it never takes the one it started before again. */
export async function takeNewest(asked: boolean) {
  if (!updates()?.isEnabled) return false;
  const within = <T>(p: Promise<T>, ms: number) => (died ? timeout(p, ms, "too slow") : p); // it may be a start that would have gone well: it isn't held up for long
  try {
    const u = await import("expo-updates"), asking = u.checkForUpdateAsync();
    // Expo's own download at the start comes first, and the answer only after it: what is on its way is waited for
    const found = await within(asking, 3000).catch((e) => { if (u.latestContext.isDownloading) return within(asking, 3 * MINUTE); throw e; }), id = found.isAvailable ? found.manifest.id : "";
    if (!id || (!asked && ls().getItem(TRIED) === id)) return false; // the same one again by itself would start over without end
    await within(u.fetchUpdateAsync(), 3 * MINUTE);
    ls().setItem(TRIED, id);
    endedWell();
    await u.reloadAsync();
    return true;
  } catch { return false; /* no network, no space, a bad signature: whoever asked says so */ }
}
