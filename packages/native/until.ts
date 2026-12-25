// A device call that waits on a sensor or a system screen always ends: its answer, a refusal, the app's screen closing, or a time limit.
import { hold } from "@utopia/util/held";

/** `start` begins listening and returns how to stop, which runs once however the wait ends. Leaving the screen resolves undefined; the limit resolves `late()` (or throws what it throws). */
export function until<T>(app: string, what: string, perm: string | null, ms: number, late: () => T, start: (done: (v: T) => void, fail: (e: unknown) => void) => () => void): Promise<T | undefined> {
  return new Promise((done, fail) => {
    let stop: (() => void) | undefined, over = false;
    const end = (how: () => void) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      drop();
      try { stop?.(); } finally { how(); } // it ends even when stopping fails
    };
    const timer = setTimeout(() => end(() => { try { done(late()); } catch (e) { fail(e); } }), ms);
    const drop = hold(app, what, perm, () => end(() => done(undefined)));
    try {
      stop = start((v) => end(() => done(v)), (e) => end(() => fail(e)));
      if (over) stop(); // it answered while starting
    } catch (e) {
      end(() => fail(e));
    }
  });
}
