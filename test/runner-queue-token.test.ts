// @vitest-environment jsdom
// @no-shell
// QTOK1 (ADR 0047): the runner queue refuses a job with no capability token, a bad one, or one that doesn't cover the job's cap.
import { describe, expect, it } from "vitest";
import { makeQueue } from "@utopia/runner/queue";
import { keygen } from "@utopia/spec/sign";
import { mint } from "@utopia/spec/tokens";
import type { Envelope } from "@utopia/sync/jobs";

const owner = keygen(), guest = keygen(), T0 = Date.now();
const store = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };
const env = (key: string, data: unknown) => ({ specversion: "1.0", id: key, source: "d1", type: "utopia.job.run", time: "", to: "d2", idempotencykey: key, data }) as unknown as Envelope;
const queue = () => { const why: string[] = []; return { why, q: makeQueue({ store: store(), roots: () => [owner.key], now: () => T0, refused: (_e, w) => why.push(w) }) }; };

describe("runner queue capability token", () => {
  it("refuses a job with no token", () => {
    const { q, why } = queue();
    expect(q.accept(env("a", { cap: "notes.add", args: null }))).toBe(false);
    expect(q.items()).toHaveLength(0);
    expect(why).toEqual(["no capability token"]);
  });
  it("refuses a token from a stranger", () => {
    const { q, why } = queue(), s = keygen();
    expect(q.accept(env("b", { cap: "notes.add", token: mint({ secret: s.secret, to: guest.key, caps: ["notes.add"], now: T0 }) }))).toBe(false);
    expect(why[0]).toMatch(/wasn't issued by one of your devices/);
  });
  it("refuses a token that doesn't cover the cap", () => {
    const { q, why } = queue();
    expect(q.accept(env("c", { cap: "mail.send", token: mint({ secret: owner.secret, to: guest.key, caps: ["notes.add"], now: T0 }) }))).toBe(false);
    expect(why[0]).toMatch(/doesn't allow mail\.send/);
  });
  it("with no roots set, queues tokenless jobs and warns once", () => {
    const warns: string[] = [], q = makeQueue({ store: store(), roots: () => [], now: () => T0, warn: (m) => warns.push(m) });
    expect(q.accept(env("e", { cap: "notes.add", args: null }))).toBe(true);
    expect(q.accept(env("f", { cap: "notes.add", args: null }))).toBe(true);
    expect(q.items()).toHaveLength(2);
    expect(warns).toHaveLength(1);
  });
  it("requireJobToken enforces even with no roots", () => {
    const why: string[] = [], q = makeQueue({ store: store(), roots: () => [], requireJobToken: true, now: () => T0, refused: (_e, w) => why.push(w) });
    expect(q.accept(env("g", { cap: "notes.add", args: null }))).toBe(false);
    expect(why).toEqual(["no capability token"]);
  });
  it("queues a job whose token covers its cap", () => {
    const { q } = queue();
    expect(q.accept(env("d", { cap: "notes.add", token: mint({ secret: owner.secret, to: guest.key, caps: ["notes.*"], now: T0 }) }))).toBe(true);
    expect(q.items().map((i) => i.key)).toEqual(["d"]);
  });
});
