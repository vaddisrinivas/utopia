// Remove, Reset data and Clear data, undoable: each returns an Undo holding what it took away, in memory only.
// The toast that offers it holds it for UNDO_MS (renderer/ui.tsx); when the toast goes, so does the Undo.
import type { JsonObject } from "../a2ui";
import { library } from "../../packages/device/device";
import { perms } from "../../packages/runtime/perms";

const ls = () => globalThis.localStorage;
const changes = new Set<() => void>();
/** Screens that list apps redraw after a remove, a reset or an undo. */
export const listen = (f: () => void) => (changes.add(f), () => void changes.delete(f));
/** Tell every screen that lists apps that Utopia changed under it (a restore, an import, a sync), so it reads again. */
export const tell = () => changes.forEach((f) => f());

const once = (back: () => void) => {
  let used = false;
  return () => {
    if (used) return;
    used = true;
    back();
    library.syncSoon();
    tell();
  };
};

/** Puts an installed app's data and place back through apply, as a sync does: no save listeners, so workflows don't take its items for new ones. */
function put(id: string, at: number, data: JsonObject | undefined) {
  const s = library.snapshot(), order = s.order.filter((x) => x !== id);
  order.splice(Math.max(0, at), 0, id);
  library.apply({ ...s, order, data: data ? { ...s.data, [id]: data } : s.data });
}

/** Removes an app. Its Undo puts back all Remove deletes: the file, publisher pin, data, consent, permission switches, use log and History, in the same place. */
export function removeApp(id: string) {
  const pkg = library.get(id);
  if (!pkg) return () => undefined;
  const data = library.data(id), granted = library.granted(id), at = library.ids().indexOf(id), denied = perms.denied(id), uses = perms.uses().filter((u) => u.app === id);
  const history = ls().getItem(`utopia:history:${id}`); // no library call writes these two back: their keys, as they were
  library.remove(id);
  tell();
  return once(() => {
    if (library.get(id)) return; // got again meanwhile: keep that one
    const kept = library.trash().find((t) => t.id === id);
    if (kept) { library.untrash(kept.at); put(id, at, undefined); } // the recoverable copy, key and all (a locked app unlocks again), then its place
    else {
      library.install(pkg, ""); // pins the publisher again from its signature
      put(id, at, data);
      if (granted) library.grant(id);
      if (history) ls().setItem(`utopia:history:${id}`, history);
    }
    denied.forEach((p) => perms.allow(id, p, false));
    if (uses.length) ls().setItem("utopia:uselog", JSON.stringify([...perms.uses(), ...uses].sort((a, b) => b.at - a.at)));
  });
}

/** Empties an app's data (kept in History first); it starts as new. Its Undo puts the data back. */
export function resetData(id: string) {
  const data = library.data(id);
  library.keep(id, "Before Reset data");
  library.save(id, {}); // so the reset syncs
  ls().removeItem(`utopia:data:${id}`);
  tell();
  return once(() => void (library.get(id) && data && put(id, library.ids().indexOf(id), data)));
}

/** Removes several apps at once; one Undo puts them all back, each with its data, in its place (last removed first, so the order comes back). */
export function removeMany(ids: string[]) {
  const undos = ids.map(removeApp);
  return once(() => [...undos].reverse().forEach((u) => u()));
}

/** Empties several apps' data (each kept in History first); one Undo puts it all back. */
export function resetMany(ids: string[]) {
  const undos = ids.map(resetData);
  return once(() => [...undos].reverse().forEach((u) => u()));
}
