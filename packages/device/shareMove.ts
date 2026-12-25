// Shares an older Utopia made (ADR 0167, 0173): on their owner's device they rest until the person says "Move now". One screen names them all, who has to update, and what ends.
import { log } from "@utopia/net/log";
import { w } from "@utopia/util/say";
import { library } from "./device";

const old = () => Object.entries(library.shares()).filter(([, c]) => c.role === "owner" && !c.v);
let later = false;
/** Closes the details; the shares go on resting, and the card keeps one line. */
export const moveLater = () => { later = true; };
/** The card: nothing when no share has to move. */
export function moveCard() {
  const all = old();
  if (!all.length) return [];
  const rows = all.map(([id, c]) => {
    const names = Object.entries(library.sharedBase(id).members ?? {}).filter(([m]) => m !== c.me).map(([, p]) => `${p.name?.trim() || w("Someone without a name")} (${p.role === "viewer" ? w("reader: can only see it") : w("editor: can change it")})`), name = library.get(id)?.name ?? id;
    return { text: names.length ? w("{name}: {people} come along by themselves, once they have Utopia 2.8.8 or newer.", { name, people: names.join(", ") }) : w("{name}: nobody is on its list.", { name }) };
  });
  const going = all.some(([, c]) => c.moving);
  return [{
    text: w("Shares made before this version are paused: {n}. Moving them gives each a new code.", { n: all.length }), rows: later ? [] : rows,
    ends: later ? [] : [{ text: w("Old links end. Whoever only opened a link, and isn't on a list above, needs a new one. Nothing is deleted.") }], later: later || going ? [] : [{}], now: going ? w("Go on moving") : w("Move now"),
  }];
}
/** Moves them all. One that is cut off goes on by itself with the next sync. Returns how many are still to do. */
export async function moveNow(): Promise<number> {
  later = false;
  for (const [id, c] of old()) library.setShare(id, { ...c, moving: true });
  for (const [id] of old()) await library.syncShared(id).catch((e) => log(id, "sync", (e as Error).message));
  return old().length;
}
/** Told once, in the inbox. */
export function sayMove() {
  if (!old().some(([, c]) => !c.moving) || library.inbox().some((x) => x.key === "shares/move")) return;
  library.note({ app: "utopia", key: "shares/move", title: w("Your shares are paused"), body: w("They were made with an older Utopia. Go to Settings, Workspaces to move them: it takes one tap.") });
}
