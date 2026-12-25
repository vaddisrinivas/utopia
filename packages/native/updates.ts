// Signed updates, as the app sees them (ADR 0174). The first start after an install: while the shell runs its own copy and no signed
// version has drawn a screen here, nothing runs and the store writes nothing. Phones with updates on; the web, the Mac and a build with updates off have no such wait.
import { requireOptionalNativeModule } from "expo";
import { waitsWhile } from "@utopia/util/floor";
import { ls } from "@utopia/util/store";

/** The shell number a signed version has drawn a screen for. */
export const FETCHED = "utopia:fetched";
type Native = { isEnabled?: boolean; isEmbeddedLaunch?: boolean; runtimeVersion?: string };
const updates = () => requireOptionalNativeModule<Native>("ExpoUpdates");

waitsWhile(() => {
  const u = updates();
  return !!u?.isEnabled && !!u.isEmbeddedLaunch && ls()?.getItem(FETCHED) !== u.runtimeVersion;
});

/** A screen is drawn: under a downloaded version, the wait is over for this shell. */
export const drawn = () => {
  const u = updates();
  if (u?.isEnabled && !u.isEmbeddedLaunch && u.runtimeVersion) ls().setItem(FETCHED, u.runtimeVersion);
};

const TRIED = "utopia:tried";
/** Takes the newest signed version and starts it. False when there is none to take; by itself it never takes the one it started before again. */
export async function takeNewest(asked: boolean) {
  if (!updates()?.isEnabled) return false;
  try {
    const u = await import("expo-updates"), found = await u.checkForUpdateAsync(), id = found.isAvailable ? found.manifest.id : "";
    if (!id || (!asked && ls().getItem(TRIED) === id)) return false; // the same one again by itself would start over without end
    await u.fetchUpdateAsync();
    ls().setItem(TRIED, id);
    await u.reloadAsync();
    return true;
  } catch { return false; /* no network, no space, a bad signature: whoever asked says so */ }
}
