// @no-shell
// A job whose send may have arrived is not run again on its own: it waits for the person.
import { describe, expect, it } from "vitest";
import { UNSURE } from "@utopia/net/fetch";
import { makeQueue } from "@utopia/runner/queue";

describe("the job queue", () => {
  const run = async (text: string) => {
    let n = 0;
    const mem = new Map<string, string>(), q = makeQueue({ store: { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v) }, waits: [1, 1], backoff: [0, 0, 0], exec: async () => (n++, { ok: false, text }) });
    q.accept({ idempotencykey: "k", data: { cap: "mail.send", args: {} }, source: "d" } as never);
    for (let i = 0; i < 6; i++) await q.drain();
    return { n, q };
  };
  it("an uncertain send is one run, then the person's choice", async () => {
    const { n, q } = await run(`Shelf said 502: ${UNSURE}`);
    expect(n).toBe(1);
    expect(q.dead()[0].error).toContain(UNSURE);
    expect(q.retryDead("k")).toBe(true);
  });
  it("a plain failure still gets its later tries", async () => expect((await run("no list")).n).toBe(4));
});
