import { sleep } from "@utopia/util/time";

/** Files a build ships as modules that run when asked for (Metro's lazy `require.context`). */
export type Ctx<T> = { keys(): string[]; (k: string): Promise<T | { default: T }> };

/** Every file of `c`, in the order of its keys, a frame's worth at a time: running a thousand app files in one go holds a phone's screen for seconds. */
export const readAll = async <T>(c: Ctx<T>): Promise<T[]> => {
  const out: T[] = [];
  let from = Date.now();
  for (const k of c.keys()) {
    if (Date.now() - from > 16) { await sleep(0); from = Date.now(); }
    const m = await c(k);
    out.push("default" in (m as object) ? (m as { default: T }).default : (m as T));
  }
  return out;
};
