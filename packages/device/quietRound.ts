// A share's round that runs by itself (the open app asks every 20 seconds, and after each sync). When nothing changed here and every space it reads at the relay is where it was, only that is asked:
// nothing is opened, merged or written. A round a person asked for never comes through here: it runs at once and in full, and the ones that run by themselves wait until it is done.
import { unasked } from "@utopia/net/rules";
import { isNostr } from "@utopia/runtime/session/nostrPort";
import { offScreen, type Share, ToMove } from "@utopia/runtime/session/shared";
import { listenIn, unmoved } from "@utopia/runtime/session/sync";
import { resting } from "@utopia/sync/applock";
import { ls } from "@utopia/util/store";
import { answered, library } from "./device";
import { voices } from "./shareOwners";
import { goingApps, homes, indexId, isIndex, shareOf } from "./workspaceShare";

/** After this long a round runs in full all the same: some things change by the time alone (a pass to renew, a value from a clock ahead). Nor is a round waited for any longer: its request may never end. */
const FULL = 5 * 60_000;
/** `left`: rounds until everybody whose word counts was asked (each asks one). `rests`: a share from before 2.8.8, which every round refuses until its owner moves it. */
type Quiet = { at: number; here: string; there: Map<string, number>; left: number; rests?: ToMove };
const quiet = new Map<string, Quiet>(), going = new Map<string, { round: Promise<boolean>; next?: Promise<boolean> }>(), asked = new Map<string, Set<Promise<unknown>>>();

/** What a round takes along: the app without this device's screen, its answers, and in a workspace its apps. */
const made = (id: string) => JSON.stringify([ls().getItem(`utopia:pkg:${id}`), offScreen({ [id]: library.data(id) }, id, library.get(id))[id], answered(id), unasked(id), !!resting(id), homes(id), isIndex(id) && goingApps(id)]);
/** What it goes by: the share, what that last held, and whether something sent has had no answer. */
const base = (id: string, ws?: string) => JSON.stringify([id, ...(ws ? [indexId(ws)] : [])].flatMap((x) => [library.shareOf(x), ls().getItem(`utopia:shareBase:${x}`), ls().getItem(`utopia:shareOut:${x}`) !== null]));
/** Whether every place the share's news can come from is one a round has read: not while it waits to be let in, for a person's choice or for an answer to an order, nor just after a move. */
const settled = (id: string, c: Share | null | undefined) => !library.sharedBase(id).doubt && !!c?.code && !isNostr(c.relay) && !c.ask && !c.both && !c.prev && !c.moving && !c.open?.length;
/** The app in the share of this member: what one device knows says nothing about another one's. */
const keyOf = (id: string, ws?: string) => `${(ws ? shareOf(ws) : library.shareOf(id))?.me}/${id}`;
/** When `p` has ended, well or not; at the latest after `FULL`. */
const ended = (p: Promise<unknown>) => new Promise<void>((ok) => { const t = setTimeout(ok, FULL), done = () => (clearTimeout(t), ok()); p.then(done, done); });

/** Notes a round of the app that is under way, whoever asked for it. */
export function underWay<T>(id: string, round: Promise<T>): Promise<T> {
  const at = keyOf(id), all = asked.get(at) ?? new Set();
  asked.set(at, all.add(round));
  const done = () => void (all.delete(round), all.size || asked.delete(at));
  round.then(done, done);
  return round;
}
/** Runs `round` for the app, or says true when it would find nothing. Never two at a time: who asks while one runs gets the one after it, which sees what was typed meanwhile. `ws`: the workspace whose share the app is in. */
export function quietRound(id: string, round: () => Promise<boolean>, ws?: string): Promise<boolean> {
  const now = going.get(keyOf(id, ws));
  if (now) return (now.next ??= ended(now.round).then(() => start(id, round, ws)));
  return start(id, round, ws);
}
function start(id: string, round: () => Promise<boolean>, ws?: string): Promise<boolean> {
  const at = keyOf(id, ws), mine: { round: Promise<boolean>; next?: Promise<boolean> } = { round: once(id, round, ws).finally(() => { if (!mine.next && going.get(at) === mine) going.delete(at); }) };
  going.set(at, mine);
  return mine.round;
}
async function once(id: string, round: () => Promise<boolean>, ws?: string): Promise<boolean> {
  const at = keyOf(id, ws), other = asked.get(keyOf(id));
  if (other) await ended(Promise.allSettled(other)); // a person's: a second one beside it would only make it slower, a first upload on a phone without end
  const had = quiet.get(at), take = made(id), was = take + base(id, ws), same = had && Math.abs(Date.now() - had.at) < FULL && had.here === was && (await unmoved(had.there)) ? had : undefined;
  if (same?.rests) throw same.rests;
  if (same && !same.left) return true;
  quiet.delete(at);
  const heard = listenIn(), keep = (more: Partial<Quiet>) => {
    const here = take + base(id, ws);
    // only a round that left all as it was: one that learned something may have a second step (a right that ended), and what was typed meanwhile, written there, or sent without an answer is for the next one
    if (here !== was || !settled(ws ? indexId(ws) : id, ws ? shareOf(ws) : library.shareOf(id)) || !heard.at.size || made(id) !== take || ls().getItem(`utopia:shareOut:${id}`) !== null) return;
    quiet.set(at, same?.here === here ? { ...same, there: new Map([...heard.at, ...same.there]), left: same.left - 1 } : { at: Date.now(), here, there: heard.at, left: voices(id) - 1, ...more });
  };
  try {
    const ok = await round();
    if (ok) keep({});
    return ok;
  } catch (e) {
    if (e instanceof ToMove) keep({ rests: e });
    throw e;
  } finally { heard.stop(); }
}
