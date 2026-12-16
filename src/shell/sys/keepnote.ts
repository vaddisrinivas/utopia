// Safari tab only, once: the browser may clear Utopia's data after 7 days without a visit (apps/system/keepnote.utopia.json). Shown after the first-run welcome, never over it.
import { Platform } from "react-native";
import app from "../../../apps/system/keepnote.utopia.json";
import { KEEP_NOTE_KEY, isStandalone, showKeepNote, storageState } from "../../../packages/native/persist";
import { ops, provide, system } from "../capabilities";
import { introSeen } from "../introState";
import { router } from "expo-router";
import { one } from "./kit";

let on = false;
const done = () => (globalThis.localStorage.setItem(KEEP_NOTE_KEY, "1"), (on = false));
provide("keepnote", "Whether to show the note that Safari may delete Utopia's data", () => ({ note: one(on) }), {
  warm: async () => {
    if (Platform.OS !== "web" || !introSeen()) return; // not over the first-run welcome: next visit
    const s = await storageState();
    on = showKeepNote({ web: true, ua: globalThis.navigator?.userAgent ?? "", standalone: isStandalone(), persistent: s.persistent === true, dismissed: !!globalThis.localStorage.getItem(KEEP_NOTE_KEY) });
  },
});
ops("keepnote", { dismiss: ["Dismiss the Safari note for good", "", () => void done()], connect: ["Dismiss the Safari note and open Settings to connect a folder", "", () => (done(), void router.push("/settings"))] });
export const keepnote = system("keepnote", app);
