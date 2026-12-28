// The one place a watch meets the live link (docs/decisions/0033-watch-companions.md): modules/utopia-watch takes the glance to the
// watch and hands over what the watch asked, which the codec checks. No module (web, tests, a build without a watch): nothing happens.
import { requireOptionalNativeModule } from "expo";
import { decodeAsk, watchDone, watchGlance, type WatchAsk } from "./watch";
import type { Glance } from "./glance";
import { heldBy } from "@utopia/net/rules";

type Native = { send(json: string): boolean | void; held?(): string[]; forget?(n: number): void; addListener(e: "message", f: (m: { json: string }) => void): { remove(): void } };
const mod = requireOptionalNativeModule<Native>("UtopiaWatch");

let lastGlance = "", alsoGlance: ((json: string) => void) | undefined;
/** Also hands each changed glance to `f` (the relay mailbox of a watch on its own, watchPost.ts); the returned function stops it. */
export const watchGlanceAlso = (f?: (json: string) => void) => { alsoGlance = f; return () => { alsoGlance = undefined; }; };
/** Hands the watch the glance when it changed (the watch keeps the last one, so it shows with the phone away). */
export function watchGlanceTo(g: Glance) {
  const key = JSON.stringify({ ...g, at: 0 });
  if (!mod || heldBy()?.erase || key === lastGlance) return; // a watch being erased is given nothing more
  const json = watchGlance(g);
  if (mod.send(json) !== false) lastGlance = key; // refused: the next call sends it
  alsoGlance?.(json);
}

/** What the watch asks (a button on its glance, a notification's action, dictation): each is read by the codec and answered in a line the watch shows. Always on, like Siri's: the answer is Utopia's own consent (voice()). */
export function watchAsks(answer: (a: WatchAsk) => Promise<string>) {
  if (!mod) return () => undefined;
  const on = mod.addListener("message", ({ json }) => {
    const a = decodeAsk(json);
    if (a) void answer(a).then((text) => mod.send(watchDone(a.id, text)));
  });
  return () => on.remove();
}
