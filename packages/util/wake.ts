// What else to do when the system wakes Utopia in the background: a module registers here, the background run (runner/background.ts) calls it.
const also: (() => Promise<unknown>)[] = [];
export const onWake = (f: () => Promise<unknown>) => void also.push(f);
export const woke = () => Promise.all(also.map((f) => f()));
