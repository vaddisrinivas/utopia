// The one place a watch meets the live link (docs/decisions/0033-watch-companions.md): modules/utopia-watch hands over what the watch
// sent, the codec checks it, and the live session's sink takes it. Listening starts when a live session does and stops when it ends, so
// outside one nothing is read and heart rate is dropped. No module (web, tests, a build without a watch): nothing happens.
import { requireOptionalNativeModule } from "expo";
import { decodeWatch, watchLayout, watchSession, type WatchMessage } from "../utopia/watch";

type Native = { send(json: string): void; addListener(e: "message", f: (m: { json: string }) => void): { remove(): void } };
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
