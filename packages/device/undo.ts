// Remove, Reset data and Clear data, undoable: each returns an Undo holding what it took away, in memory only.
// The toast that offers it holds it for UNDO_MS (renderer/ui.tsx); when the toast goes, so does the Undo.
import { UserError } from "@utopia/util/say";
import { tell } from "@utopia/util/changes";
import { library } from "./device";
import { isShut } from "@utopia/sync/applock";
import { mayOpen } from "@utopia/net/rules";

/** Closed by whoever manages this device or locked it: nobody empties or removes it meanwhile. Asked before anything goes. */
const notClosed = (ids: string[]) => { const id = ids.find((x) => !mayOpen(x)); if (id) throw new UserError("{name} is closed on this device", { name: library.get(id)?.name ?? id }); };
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
export function removeApp(id: string) {
  const pkg = library.get(id);
  if (!pkg) return () => undefined;
  notClosed([id]);
  const at = library.ids().indexOf(id), took = library.remove(id)!; // kept: Recently removed holds it all, and so does this Undo
  tell();
  return once(() => {
    if (library.get(id)) return; // got again meanwhile: keep that one
    const listed = library.trash().some((t) => t.at === took.at);
    if (listed) library.untrash(took.at);
    else library.bringBack(took); // Recently removed was emptied meanwhile
    library.place(id, at, undefined, listed ? undefined : took.lock);
  });
}

/** Empties an app's data (kept in History first); it starts as new. Its Undo puts the data back. */
export function resetData(id: string) {
  notClosed([id]);
  const data = library.reset(id);
  tell();
  return once(() => {
    if (!data || !library.get(id)) return;
    if (library.data(id)) library.keep(id, "Before a restore"); // what was added since the reset
    library.place(id, library.ids().indexOf(id), data);
  });
}

/** `f` for each of `ids`, as one Undo (last first, so the order comes back). One that is refused puts back those before it, as there is no Undo to offer. */
function each(ids: string[], f: (id: string) => () => void) {
  const undos: (() => void)[] = [], back = () => [...undos].reverse().forEach((u) => u());
  try { for (const id of ids) undos.push(f(id)); } catch (e) { back(); throw e; }
  return once(back);
}
/** Removes several apps at once; one Undo puts them all back, each with its data, in its place. */
export function removeMany(ids: string[]) {
  notClosed(ids);
  return each(ids, removeApp);
}

/** Empties several apps' data (each kept in History first); one Undo puts it all back. */
export function resetMany(ids: string[]) {
  notClosed(ids);
  const shut = ids.find(isShut);
  if (shut) throw new UserError("{name} is locked: unlock it first", { name: library.get(shut)?.name ?? shut }); // before anything is reset
  return each(ids, resetData);
}
