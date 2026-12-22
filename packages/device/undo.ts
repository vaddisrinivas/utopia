// Remove, Reset data and Clear data, undoable: each returns an Undo holding what it took away, in memory only.
// The toast that offers it holds it for UNDO_MS (renderer/ui.tsx); when the toast goes, so does the Undo.
import { UserError } from "@utopia/util/say";
import { tell } from "@utopia/util/changes";
import { library, raw } from "./device";
import { isShut } from "@utopia/sync/applock";
import { perms } from "@utopia/runtime/perms";
import { ls } from "@utopia/util/store";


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

/** Removes an app. Its Undo puts back all Remove deletes: the file, publisher pin, data, consent, permission switches, use log and History, in the same place. */
/** `since`: the Recently removed list keeps everything removed from then on, so one Undo of a bulk remove has them all. */
export function removeApp(id: string, since?: number) {
  const pkg = library.get(id);
  if (!pkg) return () => undefined;
  const data = raw(id), lock = library.snapshot().locks?.[id], granted = library.granted(id), at = library.ids().indexOf(id), denied = perms.denied(id), uses = perms.uses().filter((u) => u.app === id);
  const history = ls().getItem(`utopia:history:${id}`); // no library call writes these two back: their keys, as they were
  library.remove(id, since);
  tell();
  return once(() => {
    if (library.get(id)) return; // got again meanwhile: keep that one
    const kept = library.trash().find((t) => t.id === id);
    if (kept) { library.untrash(kept.at); library.place(id, at); } // the recoverable copy, key and all (a locked app unlocks again), then its place
    else {
      library.install(pkg, ""); // pins the publisher again from its signature
      library.place(id, at, data, lock);
      if (granted) library.grant(id);
      if (history) ls().setItem(`utopia:history:${id}`, history);
    }
    denied.forEach((p) => perms.allow(id, p, false));
    if (uses.length) ls().setItem("utopia:uselog", JSON.stringify([...perms.uses(), ...uses].sort((a, b) => b.at - a.at)));
  });
}

/** Empties an app's data (kept in History first); it starts as new. Its Undo puts the data back. */
export function resetData(id: string) {
  const data = library.reset(id);
  tell();
  return once(() => void (data && library.get(id) && library.place(id, library.ids().indexOf(id), data)));
}

/** Removes several apps at once; one Undo puts them all back, each with its data, in its place (last removed first, so the order comes back). */
export function removeMany(ids: string[]) {
  const since = Date.now(), undos: (() => void)[] = [];
  try {
    for (const id of ids) undos.push(removeApp(id, since));
  } catch (e) { // one couldn't be kept: put back the ones already removed, as there is no Undo to offer
    [...undos].reverse().forEach((u) => u());
    throw e;
  }
  return once(() => [...undos].reverse().forEach((u) => u()));
}

/** Empties several apps' data (each kept in History first); one Undo puts it all back. */
export function resetMany(ids: string[]) {
  const shut = ids.find(isShut);
  if (shut) throw new UserError("{name} is locked: unlock it first", { name: library.get(shut)?.name ?? shut }); // before anything is reset
  const undos = ids.map(resetData);
  return once(() => [...undos].reverse().forEach((u) => u()));
}
