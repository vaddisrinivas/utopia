// An iPhone keeps an app's keys when the app is deleted, and the next install reads them: perhaps the next person's. A store without a single entry is a new install (an update,
// a phone put back from a backup and an app offloaded by iOS all keep theirs). Sign-ins to other services go at once. What opens the person's own synced data stays, as it may be
// the only way to it: the first screen asks whether to use it or to start fresh (src/shell/held.ts).
import * as SecureStore from "expo-secure-store";
import type { Secret } from "@utopia/net/secrets";
import { BEFORE } from "@utopia/util/floor";
import { isIOS } from "@utopia/util/platform";
import { ls } from "@utopia/util/store";

export const OWN: Secret[] = ["sync", "devices", "fileKeys", "share", "watch"]; // an app's lock key stays too, but its name can't be listed
const SIGN_INS: Secret[] = ["key", "dav", "drime", "conn", "hook", "google", "googleRefresh", "clouds"];
const held = (names: Secret[]) => names.flatMap((n) => [`utopia.${n}`, `utopia.${n}.other`]).filter((k) => SecureStore.getItem(k)); // throws while the phone is locked
if (isIOS()) {
  try {
    // the keys first: only a phone that gives them out can also be believed when it says its store is empty (before the first unlock neither can be read)
    const out = held(SIGN_INS), own = held(OWN);
    if (ls().length === 0) {
      out.forEach((k) => SecureStore.setItem(k, "", { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY })); // a blank: deleting is async and could land after a new one
      if (own.length) ls().setItem(BEFORE, "1");
    }
  } catch { /* locked, or a store that can't be read: not known to be a new install, so everything stays */ }
}
