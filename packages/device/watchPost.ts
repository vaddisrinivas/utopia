// The phone's end of a watch on its own (watchmail.ts has the codec, ADR 0057): pairs the watch when it asks over the watch link, posts each new glance to the
// watch's mailbox on the relay, and answers the asks it finds in its own box. Runs while Utopia does; no watch module, no http relay, no pairing: nothing happens.
import { requireOptionalNativeModule } from "expo";
import { secret, setSecret } from "@utopia/net/secrets";
import { defaultRelay } from "./bundle";
import { library } from "./device";
import { log } from "@utopia/net/log";
import { copyKv } from "@utopia/sync/applock";
import { httpMail, roomOf } from "@utopia/sync/live";
import { decodeAsk, watchDone, type WatchAsk } from "./watch";
import { linkAgain, linkOnce, linkSend, watchGlanceAlso } from "./watchLink";
import { code, decodePair, openFromWatch, pair, pairing, toWatch, type Paired } from "./watchmail";
import { fromParts, fromWatch as syncFromWatch, toDeliver, toWatch as syncToWatch, type Io } from "./watchsync";
import { outbox, readSync, syncStatus } from "@utopia/runtime/watchSync";

type Native = { send(json: string): boolean | void; /* false: refused, try again */ held?(): string[]; forget?(n: number): void; addListener(e: "message", f: (m: { json: string }) => void): { remove(): void } };
const mod = requireOptionalNativeModule<Native>("UtopiaWatch");
const MAX = 8000; // sealed it is twice that in hex, under the relay's 16 KB for a letter
import { sleep } from "@utopia/util/time";
import { ownOnly } from "@utopia/net/manage";
import { heldBy } from "@utopia/net/rules";
import { isLocked } from "@utopia/runtime/shut";
import { ls } from "@utopia/util/store";

/** The phone's side of a watch's own data (ADR 0074): the apps a watch carries are those that list "watch" in targets.devices. */
export const io: Io = { data: (id) => library.data(id), has: (id) => !!library.get(id), save: (id, d) => (library.readOnly(id) ? false : library.save(id, d as never)), get: copyKv.get, set: copyKv.set, keep: (found) => library.keepBoth(found), backup: (id) => library.keep(id, "Before the watch emptied a table") };
/** Never a managed workspace's app: a watch can only be erased whole, and that would take the person's own unsent entries on it too (ADR 0172). */
export const carried = () => ownOnly(library.all(), (a) => a.utopia.id).filter((a) => (a.utopia.targets?.devices as string[] | undefined)?.includes("watch"));
const queue = outbox(io, "utopia:watchOutbox"), HEARD = "utopia:watchHeard"; // set once a watch has sent anything

let kept: Paired | null | undefined;
const paired = (): Paired | null => (kept === undefined ? (kept = (() => { try { return (JSON.parse(secret("watch")) as Paired | null) || null; } catch { return null; } })()) : kept);
const mailOf = (p: Paired) => httpMail(p.relay, code(p));

/** A glance (the watch's JSON, packages/device/watch.ts) to the watch's mailbox, cut to fit a letter; the watch keeps the newest it reads. */
async function mailGlance(json: string) {
  const p = paired();
  if (!p) return;
  let g = JSON.parse(json) as { apps: unknown[] };
  while (JSON.stringify(g).length > MAX && g.apps.length) g = { ...g, apps: g.apps.slice(0, -1) };
  try { const m = mailOf(p); await m.make(); await m.post(p.id, "h", toWatch(p, JSON.stringify(g))); } catch { /* the relay is away: the next glance goes */ }
}

let refused = false; // the link took no letter just now: the loop tries again
const cleared = new Set<string>(); // the apps whose older copy was taken off the link

/** One letter to the watch, both ways it can be reached: the watch link (kept per type, so a watch that wakes up later reads the last) and the relay's mailbox (when paired). True when the mailbox took it, or with none when the link didn't refuse it. */
async function tell(p: Paired | null, letter: string, link: boolean) {
  const went = !link || linkSend(letter) !== false;
  if (!p) { refused ||= !went; return went; }
  try { const m = mailOf(p); await m.make(); await m.post(p.id, "h", toWatch(p, letter)); return true; } catch { return false; }
}

/** Of a locked app nothing goes; what the watch adds to it still comes. */
const toSend = (app: string, n: number) => (isLocked(app) ? null : syncToWatch(io, app, n));
/** Gives the watch what it lacks: each carried app's file (once per version, in parts) and each app's data that changed here and was not yet sent. A letter that did not go is tried again next round. */
async function run() {
  const p = paired();
  refused = false;
  if (p) {
    const book = JSON.parse(ls().getItem("utopia:watchSent") || "{}") as Record<string, Record<string, string>>, sent = book[p.id] ?? {};
    for (const [id, rev, letters] of toDeliver(sent, carried().map((a) => ({ id: a.utopia.id, file: JSON.stringify(a) })))) {
      let ok = true;
      for (const l of letters) if (!(ok = await tell(p, l, false))) break;
      if (!ok) break;
      book[p.id] = { ...book[p.id], [id]: (sent[id] = rev) };
      ls().setItem("utopia:watchSent", JSON.stringify(book));
      queue.mark(id); // its data follows the file
    }
  }
  for (const [app, n] of queue.pending()) {
    const out = toSend(app, n);
    if (!out) { queue.sent(app, n); continue; } // no data here, or none it may have
    // the link repeats what it holds with each glance: an older copy must not follow data that went in parts. A letter with no data takes its place
    if (!out.big) cleared.delete(app);
    else if (p && !cleared.has(app) && linkSend(JSON.stringify({ v: 1, t: "sync", app })) !== false) cleared.add(app);
    let ok = out.letters.length > 0;
    for (const l of out.letters) if (!(ok = await tell(p, l, !out.big) && ok)) break; // parts go by the relay only (the link keeps one entry per type)
    if (ok && !out.big) queue.sent(app, n); // one letter: sent. Parts: cleared when the watch acknowledges them
    if (out.big && !p) io.set(`await:${app}`, ""); // no relay to carry parts: nothing is awaited
  }
  // never silent: an app whose data has not reached the watch says so in the inbox, once, until it has (someone with no watch is not told)
  const left = new Set(p || ls().getItem(HEARD) ? queue.pending().map(([a]) => a) : []);
  for (const { utopia: { id } } of carried()) {
    const key = `watch:${id}`, title = !left.has(id) ? undefined : syncStatus(io, queue, id) === "Syncing…" ? "Syncing to your watch…" : "Not synced to your watch yet";
    if (library.inbox().find((n) => n.key === key)?.title === title) continue;
    library.dropNotes(key);
    if (title) library.note({ app: id, title, body: "Its data goes to the watch as soon as it can.", key, info: true });
  }
}

let busy: Promise<void> = Promise.resolve();
const deliver = () => (heldBy() ? ((refused = true), busy) : (busy = busy.then(run, run))); // one round at a time; none from a locked device or one being erased (refused: tried again)

/** A `sync` letter from the watch (over the link or through the relay): joined into the phone's copy of that app, and the phone's copy goes back when the watch lacks something of it. */
function fromWire(text: string) {
  const t = (() => { try { return JSON.parse(text).t; } catch { return ""; } })();
  if (t === "data" || t === "ack") {
    const r = fromParts(io, queue, text);
    if (r?.ack) void tell(paired(), r.ack, false);
    if (r?.reply) { const id = String(JSON.parse(text).id); queue.mark(id); }
    return true;
  }
  if (t === "unpair") { // the room names the pairing: a late letter ends no newer one
    const p = paired();
    if (p && JSON.parse(text).room === roomOf(code(p))) { kept = null; setSecret("watch", ""); linkOnce('{"v":1,"t":"mailbox"}'); }
    return true;
  }
  const s = readSync(text);
  if (s && !carried().some((a) => a.utopia.id === s.app)) log(s.app, "workflow", "the watch sent data for an app that is not on this phone, or not for a watch");
  else if (s && syncFromWatch(io, s.app, s.data)) queue.mark(s.app);
  return !!s;
}

/** Starts pairing and the loop that answers the watch's asks; the returned function stops both. */
export function startWatchMail(answer: (a: WatchAsk) => Promise<string>) {
  if (!mod) return () => undefined;
  let alive = true, after = 0;
  const off = watchGlanceAlso((json) => void mailGlance(json));
  const saved = library.onSave((id) => { if (carried().some((a) => a.utopia.id === id)) { queue.mark(id); void deliver(); } }); // an app's change here goes to the watch
  const all = () => { carried().forEach((a) => queue.mark(a.utopia.id)); void deliver(); };
  let said: string | undefined; // the pairing this phone holds, for a watch that came from another phone: it goes back to its own copy of each app
  const say = () => { const p = paired(), room = p ? roomOf(code(p)) : ""; if (room !== said && !heldBy() && linkSend(JSON.stringify({ v: 1, t: "paired", room })) !== false) said = room; };
  const take = (json: string) => {
    if (!ls().getItem(HEARD)) ls().setItem(HEARD, "1");
    if (fromWire(json)) return void deliver();
    const pub = decodePair(json), relay = library.syncConfig()?.relay || defaultRelay();
    const p = pub ? pair(pub, relay) : null;
    if (!p) return;
    kept = p;
    after = 0;
    setSecret("watch", JSON.stringify(p));
    linkOnce(pairing(p));
    say();
    all(); // a watch just paired has nothing yet
  };
  const on = mod.addListener("message", ({ json }) => take(json));
  // what came while Utopia was closed, kept by the native module: forgotten only once it is taken and its asks are answered
  const held = mod.held?.() ?? [];
  void Promise.all(held.map(async (json) => {
    const a = decodeAsk(json);
    if (!a) return take(json);
    const text = await answer(a);
    linkOnce(watchDone(a.id, text));
  })).then(() => mod.forget?.(held.length), (e) => log("", "workflow", `couldn't take what the watch sent: ${String(e)}`));
  all(); // the link's own copy starts empty with the app and its first letter replaces what waited there: everything goes again (joining twice changes nothing)
  void (async () => {
    while (alive) {
      if (!heldBy()) linkAgain();
      say();
      const p = paired();
      if (!p) { if (refused) await deliver(); await sleep(5000); continue; }
      try {
        const m = mailOf(p);
        await m.make();
        const got = await m.poll("h", after);
        if (!got.length) after = 0; // all taken and dropped by the relay: ask from the start, as a room it made anew numbers from 1
        for (const l of got) {
          after = l.n;
          const text = openFromWatch(p, l.blob);
          if (text === null || fromWire(text)) continue;
          const a = decodeAsk(text);
          if (a) await m.post(p.id, "h", toWatch(p, watchDone(a.id, await answer(a))));
        }
        await deliver();
      } catch { await sleep(5000); }
    }
  })();
  return () => { alive = false; on.remove(); off(); saved(); };
}
