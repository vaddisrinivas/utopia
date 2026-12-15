// The phone's end of a watch on its own (packages/device/watchmail.ts, ADR 0057): pairs the watch when it asks over the watch link, posts each new glance to the
// watch's mailbox on the relay, and answers the asks it finds in its own box. Runs while Utopia does; no watch module, no http relay, no pairing: nothing happens.
import { requireOptionalNativeModule } from "expo";
import { secret, setSecret } from "../../packages/native/secrets";
import { defaultRelay } from "../../packages/device/bundle";
import { library } from "../../packages/device/device";
import { httpMail } from "../../packages/blocks/live";
import { watchDone, type WatchAsk } from "../../packages/device/watch";
import { watchGlanceAlso } from "./watch";
import { code, decodePair, fromWatch, pair, pairing, toWatch, type Paired } from "../../packages/device/watchmail";

type Native = { send(json: string): void; addListener(e: "message", f: (m: { json: string }) => void): { remove(): void } };
const mod = requireOptionalNativeModule<Native>("UtopiaWatch");
const MAX = 8000; // sealed it is twice that in hex, under the relay's 16 KB for a letter
const nap = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

/** Starts pairing and the loop that answers the watch's asks; the returned function stops both. */
export function startWatchMail(answer: (a: WatchAsk) => Promise<string>) {
  if (!mod) return () => undefined;
  let alive = true, after = 0;
  const off = watchGlanceAlso((json) => void mailGlance(json));
  const on = mod.addListener("message", ({ json }) => {
    const pub = decodePair(json), relay = library.syncConfig()?.relay || defaultRelay();
    const p = pub ? pair(pub, relay) : null;
    if (!p) return;
    kept = p;
    after = 0;
    setSecret("watch", JSON.stringify(p));
    mod.send(pairing(p));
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
          const a = fromWatch(p, l.blob);
          if (a) await m.post(p.id, "h", toWatch(p, watchDone(a.id, await answer(a))));
        }
      } catch { await nap(5000); }
    }
  })();
  return () => { alive = false; on.remove(); off(); };
}
