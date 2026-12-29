// What an app holds (a Bluetooth link, a port, an NFC session, a recorder, a player, the screen kept on) belongs to it, and is let go
// when its screen closes (after GRACE, so reopening keeps it), when it is removed, or when it loses the permission. One list for all of them.
// What the person started to have running while they do something else (`stays`: music, a recording) outlives the screen, not the other two.
import { onRemoved } from "./removed";

type Held = { app: string; perm: string | null; free: () => unknown; stays: boolean };
const held = new Map<string, Held>(), screens = new Map<string, number>(), leaving = new Map<string, ReturnType<typeof setTimeout>>();
export const GRACE = 5000;

/** Records that `app` holds `what`; `free` lets it go. Returns the way to say it was let go already. */
export function hold(app: string, what: string, perm: string | null, free: () => unknown, stays = false): () => void {
  const k = `${app}\n${what}`, h = { app, perm, free, stays };
  held.set(k, h);
  return () => void (held.get(k) === h && held.delete(k));
}

/** Whether any app holds something now: a restart would cut it off. */
export const holding = () => held.size > 0;

/** Lets go of everything `app` holds, or only what needs `perm`, or (`closing`) only what doesn't outlive its screen. */
export function release(app: string, perm?: string, closing = false): void {
  for (const [k, h] of held) {
    if (h.app !== app || (perm !== undefined && h.perm !== perm) || (closing && h.stays)) continue;
    held.delete(k);
    void new Promise((r) => r(h.free())).catch((e) => console.warn(`release ${k}`, e));
  }
}

/** An app's screen opened; the function returned says it closed. */
export function onScreen(app: string): () => void {
  clearTimeout(leaving.get(app));
  screens.set(app, (screens.get(app) ?? 0) + 1);
  return () => {
    const left = (screens.get(app) ?? 1) - 1;
    screens.set(app, left);
    if (!left) leaving.set(app, setTimeout(() => release(app, undefined, true), GRACE));
  };
}
onRemoved((id) => release(id));
