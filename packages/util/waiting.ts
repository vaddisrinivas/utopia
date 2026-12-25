// What a native is waiting for the person to do (hold a tag near the phone), with a way to stop: state and emitter only, no React. The sheet that shows it is kit/ScanSheet.tsx.
export type Waiting = { text: string; cancel: () => void };
let now: Waiting | null = null;
const hosts = new Set<() => void>();
const set = (w: Waiting | null) => ((now = w), hosts.forEach((f) => f()));
/** Shows `text` with Cancel until the returned function is called. */
export const wait = (text: string, cancel: () => void) => {
  const mine = { text, cancel };
  set(mine);
  return () => void (now === mine && set(null));
};
export const waitingNow = () => now;
export const onWaiting = (f: () => void) => (hosts.add(f), () => void hosts.delete(f));
