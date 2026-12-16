// Worker capability (ADR 0065): run a pure function off the main thread. Where there is no worker the same call runs inline, so callers never branch.
export type Job = (input: unknown) => unknown | Promise<unknown>;
export type Spawn = () => { run(name: string, input: unknown): Promise<unknown>; stop(): void } | undefined;
export type Pool = { run(name: string, input: unknown): Promise<unknown>; stop(): void; mode: "worker" | "inline" };

/** `jobs` are the named functions allowed to run (nothing else is callable); `spawn` returns a worker handle or undefined (native, Node, tests). At most `size` run at once. */
export function pool(jobs: Record<string, Job>, spawn: Spawn, size = 2): Pool {
  const ws = Array.from({ length: Math.max(1, size) }, () => spawn()).filter((w): w is NonNullable<ReturnType<Spawn>> => !!w);
  let next = 0;
  return {
    mode: ws.length ? "worker" : "inline",
    async run(name, input) {
      if (!Object.hasOwn(jobs, name)) throw new Error(`no job ${name}`);
      return ws.length ? ws[next++ % ws.length].run(name, input) : jobs[name](input);
    },
    stop() { for (const w of ws) w.stop(); },
  };
}
