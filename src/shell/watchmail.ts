// The phone's end of a watch on its own (packages/device/watchmail.ts, ADR 0057): pairs the watch when it asks over the watch link, posts each new glance to the
// watch's mailbox on the relay, and answers the asks it finds in its own box. Runs while Utopia does; no watch module, no http relay, no pairing: nothing happens.
import { requireOptionalNativeModule } from "expo";
import { secret, setSecret } from "../../packages/native/secrets";
import { defaultRelay } from "../../packages/device/bundle";
import { library } from "../../packages/device/device";
import { httpMail } from "../../packages/blocks/live";
import { watchDone, type WatchAsk } from "../../packages/device/watch";
import { watchGlanceAlso } from "./watch";
import { code, decodePair, openFromWatch, pair, pairing, toWatch, type Paired } from "../../packages/device/watchmail";
import { decodeAsk } from "../../packages/device/watch";
import { fromParts, fromWatch as syncFromWatch, toDeliver, toWatch as syncToWatch, type Io } from "../../packages/device/watchsync";
import { outbox, readSync, syncStatus } from "../../packages/runtime/watchSync";

type Native = { send(json: string): void; addListener(e: "message", f: (m: { json: string }) => void): { remove(): void } };
const mod = requireOptionalNativeModule<Native>("UtopiaWatch");
const MAX = 8000; // sealed it is twice that in hex, under the relay's 16 KB for a letter
const nap = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The phone's side of a watch's own data (ADR 0074): the apps a watch carries are those that list "watch" in targets.devices. */
const ls = () => globalThis.localStorage;
const io: Io = { data: (id) => library.data(id), save: (id, d) => library.save(id, d as never), get: (k) => ls().getItem(k), set: (k, v) => ls().setItem(k, v), keep: (found) => library.keepBoth(found), backup: (id) => library.keep(id, "Before the watch emptied a table") };
const carried = () => library.all().filter((a) => (a.utopia.targets?.devices as string[] | undefined)?.includes("watch"));
const queue = outbox(io, "utopia:watchOutbox");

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

/** One letter to the watch, both ways it can be reached: the watch link (kept per type, so a watch that wakes up later reads the last) and the relay's mailbox (when paired). True when the mailbox took it or there is none. */
async function tell(p: Paired | null, letter: string, link: boolean) {
  if (link) mod?.send(letter);
  if (!p) return true;
  try { const m = mailOf(p); await m.make(); await m.post(p.id, "h", toWatch(p, letter)); return true; } catch { return false; }
}

/** Gives the watch what it lacks: each carried app's file (once per version, in parts) and each app's data that changed here and was not yet sent. A letter that did not go is tried again next round. */
async function run() {
  const p = paired();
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
    const out = syncToWatch(io, app, n);
    if (!out) { queue.sent(app, n); continue; } // no data here
    let ok = out.letters.length > 0;
    for (const l of out.letters) if (!(ok = await tell(p, l, !out.big) && ok)) break; // parts go by the relay only (the link keeps one entry per type)
    if (ok && !out.big) queue.sent(app, n); // one letter: sent. Parts: cleared when the watch acknowledges them
    if (out.big && !p) io.set(`await:${app}`, ""); // no relay to carry parts: nothing is awaited
  }
  // never silent: an app whose data has not reached the watch says so in the inbox until it has
  const left = new Set(queue.pending().map(([a]) => a));
  for (const a of carried()) {
    const key = `watch:${a.utopia.id}`;
    if (left.has(a.utopia.id)) library.note({ app: a.utopia.id, title: syncStatus(io, queue, a.utopia.id) === "Syncing…" ? "Syncing to your watch…" : "Not synced to your watch yet", body: "Its data goes to the watch as soon as it can.", key, info: true });
    else library.dropNotes(key);
  }
}

let busy: Promise<void> = Promise.resolve();
const deliver = () => (busy = busy.then(run, run)); // one round at a time

/** A `sync` letter from the watch (over the link or through the relay): joined into the phone's copy of that app, and the phone's copy goes back when the watch lacks something of it. */
function fromWire(text: string) {
  const t = (() => { try { return JSON.parse(text).t; } catch { return ""; } })();
  if (t === "data" || t === "ack") {
    const r = fromParts(io, queue, text);
    if (r?.ack) void tell(paired(), r.ack, false);
    if (r?.reply) { const id = String(JSON.parse(text).id); queue.mark(id); }
    return true;
  }
  const s = readSync(text);
  if (s && carried().some((a) => a.utopia.id === s.app) && syncFromWatch(io, s.app, s.data)) queue.mark(s.app);
  return !!s;
}

/** Starts pairing and the loop that answers the watch's asks; the returned function stops both. */
export function startWatchMail(answer: (a: WatchAsk) => Promise<string>) {
  if (!mod) return () => undefined;
  let alive = true, after = 0;
  const off = watchGlanceAlso((json) => void mailGlance(json));
  const saved = library.onSave((id) => { if (carried().some((a) => a.utopia.id === id)) { queue.mark(id); void deliver(); } }); // an app's change here goes to the watch
  const on = mod.addListener("message", ({ json }) => {
    if (fromWire(json)) return void deliver();
    const pub = decodePair(json), relay = library.syncConfig()?.relay || defaultRelay();
    const p = pub ? pair(pub, relay) : null;
    if (!p) return;
    kept = p;
    after = 0;
    setSecret("watch", JSON.stringify(p));
    mod.send(pairing(p));
    carried().forEach((a) => queue.mark(a.utopia.id)); // a watch just paired has nothing yet
    void deliver();
  });
  void (async () => {
    while (alive) {
      const p = paired();
      if (!p) { await nap(5000); continue; }
      try {
        const m = mailOf(p);
        await m.make();
        for (const l of await m.poll("h", after)) {
          after = Math.max(after, l.n);
          const text = openFromWatch(p, l.blob);
          if (text === null || fromWire(text)) continue;
          const a = decodeAsk(text);
          if (a) await m.post(p.id, "h", toWatch(p, watchDone(a.id, await answer(a))));
        }
        await deliver();
      } catch { await nap(5000); }
    }
  })();
  return () => { alive = false; on.remove(); off(); saved(); };
}
