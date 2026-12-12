import { router } from "expo-router";
import { library } from "../../utopia/device";
import app from "../../../apps/system/inbox.utopia.json";
import type { Sys } from "./kit";

import { w } from "../strings/localize";
import { ago as agoText } from "../strings";
const ago = agoText;

/** `/inbox`: one inbox for every app, reminders they set and what your workflows did; opening it marks them seen (home's badge). */
export const inbox: Sys = {
  app,
  warm: () => void globalThis.localStorage?.setItem("utopia:inboxSeen", String(Date.now())),
  state: () => {
    const notes = library.inbox().map((n) => { const a = library.get(n.app); return { icon: a?.utopia.icon ?? "", color: a?.utopia.color ?? "", title: n.title, body: n.body ? [{ text: n.body }] : [], ago: ago(n.at), open: a ? [{ app: n.app, label: w("Open {name}: {title}", { name: a.name, title: n.title }) }] : [] }; });
    return { notes, empty: notes.length ? [] : [{}], any: notes.length ? [{}] : [] };
  },
  ops: {
    open: (a) => router.push({ pathname: "/app/[id]", params: { id: String(a.app) } }),
    clear: () => library.clearInbox(),
  },
};
