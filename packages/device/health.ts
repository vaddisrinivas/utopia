import { failuresOf } from "@utopia/net/log";

/** The app health card ("why is this empty or not working"): failures in the last day and the last few distinct causes, newest first, as the value-free lines the log keeps. `n` is 0 when all is well. */
export function health(id: string, now = Date.now(), max = 3) {
  const f = failuresOf(id, now);
  return { n: f.length, causes: [...new Set(f.map((e) => `${e.kind}: ${e.msg}`))].slice(0, max) };
}
