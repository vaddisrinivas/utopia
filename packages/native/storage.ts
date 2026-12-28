import "expo-sqlite/localStorage/install"; // the device's key-value store (ls, packages/util/store.ts): imported first by whatever reads it while the app loads
import "./newInstall"; // before anything is written
import { bolted } from "@utopia/util/floor";
import { isWeb } from "@utopia/util/platform";
import { ls } from "@utopia/util/store";
import "./updates"; // says when the first start still waits

// Phones: the store refuses writes of code older than its data. The web's mirror does it itself (sync/storage/kv.ts).
if (!isWeb() && ls()) {
  const store = ls(), set = store.setItem.bind(store);
  store.setItem = (k, v) => { if (!bolted(k)) set(k, v); };
}
