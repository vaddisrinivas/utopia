import { router } from "expo-router";
import { library } from "../../utopia/device";
import app from "../../../apps/system/inbox.utopia.json";
import type { Sys } from "./kit";

const ago = (t: number) => { const m = Math.round((Date.now() - t) / 6e4); return m < 1 ? "now" : m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`; };

/** `/inbox`: one inbox for every app, reminders they set and what your workflows did; opening it marks them seen (home's badge). */
export const inbox: Sys = {
  app,
  warm: () => void globalThis.localStorage?.setItem("utopia:inboxSeen", String(Date.now())),
  state: () => {
    const notes = library.inbox().map((n) => { const a = library.get(n.app); return { icon: a?.utopia.icon ?? "", color: a?.utopia.color ?? "", title: n.title, body: n.body ? [{ text: n.body }] : [], ago: ago(n.at), open: a ? [{ app: n.app, label: `Open ${a.name}: ${n.title}` }] : [] }; });
    return { notes, empty: notes.length ? [] : [{}], any: notes.length ? [{}] : [] };
  },
  ops: {
    open: (a) => router.push({ pathname: "/app/[id]", params: { id: String(a.app) } }),
    clear: () => library.clearInbox(),
  },
};
