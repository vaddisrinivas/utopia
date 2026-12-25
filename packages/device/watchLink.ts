// The one place a watch meets the live link (docs/decisions/0033-watch-companions.md): modules/utopia-watch hands over what the watch
// sent, the codec checks it, and the live session's sink takes it. Listening starts when a live session does and stops when it ends, so
// outside one nothing is read and heart rate is dropped. No module (web, tests, a build without a watch): nothing happens.
import { requireOptionalNativeModule } from "expo";
import { decodeAsk, decodeWatch, watchDone, watchGlance, watchLayout, watchSession, type WatchAsk, type WatchMessage } from "./watch";
import type { Glance } from "./glance";
import { heldBy } from "@utopia/net/rules";

type Native = { send(json: string): boolean | void; held?(): string[]; forget?(n: number): void; addListener(e: "message", f: (m: { json: string }) => void): { remove(): void } };
const mod = requireOptionalNativeModule<Native>("UtopiaWatch");

let off: (() => void) | undefined;

/** The live link calls this when the person joins a session (sink, and the watch parts its layout asks for) and with no sink when it ends. */
export function watchTo(sink?: (m: WatchMessage) => void, parts: readonly string[] = []) {
  off?.(), (off = undefined);
  mod?.send(watchSession(!!sink, parts.includes("hr")));
  if (!sink || !mod) return;
  mod.send(watchLayout(parts));
  const on = mod.addListener("message", ({ json }) => { const m = decodeWatch(json); if (m) sink(m); });
  off = () => on.remove();
}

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
