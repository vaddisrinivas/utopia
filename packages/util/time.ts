/** Resolves after `ms` milliseconds. */
export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Rejects with `msg` if `p` has not settled within `ms`. */
export const timeout = <T,>(p: Promise<T>, ms: number, msg: string): Promise<T> => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error(msg)), ms))]);
