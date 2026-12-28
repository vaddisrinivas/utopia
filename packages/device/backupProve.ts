// Whether a backup gives back what this device holds (ADR 0186). In memory only: nothing here writes to the library.
import { utf8ToBytes } from "@noble/hashes/utils.js";
import { managedIds } from "@utopia/net/manage";
import { plain } from "@utopia/runtime/session/counted";
import { isHeldBack } from "@utopia/sync/applock";
import { homeFolders, sum } from "@utopia/sync/folder";
import { tryParse } from "@utopia/util/json";
import { library } from "@utopia/util/libraryPort";
import { isObj } from "@utopia/util/obj";
import { UserError, w } from "@utopia/util/say";
import { ls } from "@utopia/util/store";
import { fileApps, look, rest, ringOf, type Backup } from "./backup";
import { counts } from "./sharing";

type Holds = [app: string, entries: string, rows: Record<string, number>];
/** What must be in the backup made at `at`: each app (null: its file or its entries can't be read here), the order and the home folders (null: unreadable). */
export type Want = { at: number; apps: Record<string, Holds | null>; order: string[]; folders: unknown[] | null };
export class NotWhole extends UserError {}
const digest = (v: unknown) => sum(utf8ToBytes(JSON.stringify(plain(v ?? null)))), holds = (app: unknown, data: unknown, lock: unknown, ring: unknown): Holds => [digest(app), digest([data ?? {}, lock ?? null, ring]), Object.fromEntries(counts(data as never))];
const asFile = (id: string, app: object) => fileApps({ [id]: app })[id];

/** Read from the storage itself, not from `b`: what was lost while the backup was made is missed. Read in the same turn as makeBackup, worked out when the result is called; of `b` only the locks count, and the apps it says are half locked. */
export function wanted(b: Backup): () => Promise<Want> {
  const s = ls(), theirs = managedIds(), stored = Array.from({ length: s.length || 0 }, (_, i) => /^utopia:(?:data|pkg):([^#]+)$/.exec(s.key(i) ?? "")?.[1] ?? "");
  const order = library.ids().filter((id) => !theirs.has(id)), text = s.getItem("utopia:folders"), folders = tryParse<unknown>(text ?? "[]", null), bin = library.trash().map((x) => x.id);
  const all = [...new Set([...order, ...stored])].filter((id) => id && !theirs.has(id) && (order.includes(id) || !bin.includes(id))) // a removal cut short leaves entries that are in Recently removed
    .map((id) => ({ id, file: order.includes(id) || s.getItem(`utopia:pkg:${id}`) !== null, app: library.get(id), text: b.unsealed?.includes(id) ? null : isHeldBack(id) ? JSON.stringify(library.data(id) ?? {}) : s.getItem(`utopia:data:${id}`) }));
  return async () => {
    const apps: Want["apps"] = {};
    for (const { id, file, app, text: t } of all) {
      const data = tryParse<unknown>(t ?? "{}", null), empty = isObj(data) && !Object.keys(data).length;
      if (file || !empty) apps[id] = isObj(app) && isObj(data) ? holds(asFile(id, app), data, b.locks?.[id], ringOf(b.locks, id)) : null;
      await rest(); // one app at a time: the screen gets its turn
    }
    return { at: b.at, apps, order, folders: Array.isArray(folders) ? homeFolders(folders) : null };
  };
}
/** "" when the app came through as it was, else its name and the lists that are short. */
function wrongApp(b: Backup, id: string, must: Holds | null): string {
  const out = b.left?.find((l) => l.id === id), has = out ? holds(out.pkg, out.data, out.lock, out.ring) : b.apps[id] && holds(asFile(id, b.apps[id]), b.data[id], b.locks?.[id], ringOf(b.locks, id));
  if (has && must && has[0] === must[0] && has[1] === must[1]) return "";
  const short = has && must ? Object.entries(must[2]).filter(([k, n]) => has[2][k] !== n).map(([k, n]) => `${k} ${has[2][k] ?? 0}/${n}`).join(", ") : "";
  return (library.get(id)?.name ?? id) + (short && ` (${short})`);
}
/** Opens the text as a restore does, gives it, and throws, naming each app that is missing or not as it was ("Habits (habits 3/5)"). */
export async function prove(text: string, want?: Want) {
  const b = await look(text), wrong: string[] = [];
  if (!want) return b;
  for (const [id, must] of Object.entries(want.apps)) {
    const it = wrongApp(b, id, must); if (it) wrong.push(it);
    await rest();
  }
  const here = (l: string[]) => l.filter((id) => b.apps[id]), shape = (l: unknown) => JSON.stringify(homeFolders(l).map((f) => ({ ...f, apps: here(f.apps) })).filter((f) => f.apps.length));
  if (!want.folders || shape(want.folders) !== shape(b.folders)) wrong.push(w("Home folders"));
  if (here(want.order).join() !== here(b.order).join()) wrong.push(w("Order of the apps"));
  if (wrong.length) throw new NotWhole("This backup is not whole. Missing or changed: {what}", { what: wrong.join(", ") });
  return b;
}
