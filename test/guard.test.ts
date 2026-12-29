// @no-shell
// Workflow safety: approval of what a workflow needs (changes re-ask), irreversible steps, budgets, signed and replay-proof webhooks.
import { beforeEach, describe, expect, it } from "vitest";
import { inbox } from "@utopia/ai/inbox";
import { Meter, adopt, allow, approve, fingerprint, held, irreversible, needs, resetBudgets, reviewLines, revoke, signHook, standing, standings, verifyHook } from "@utopia/net/guard";

const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } });
beforeEach(() => { store.clear(); resetBudgets(); });

const flow = { id: "w1", name: "Mail it", on: "tasks/tasks", steps: [{ run: "mailer/send_email" }, { then: "notes/log" }, { text: "see https://api.example.com/x" }] };

describe("what a workflow needs", () => {
  it("lists the apps, hosts and steps that can't be undone", () => {
    const n = needs(flow);
    expect(n.apps).toEqual(expect.arrayContaining(["mailer", "notes"]));
    expect(n.hosts).toEqual(["api.example.com"]);
    expect(n.irreversible).toEqual(["mailer/send_email"]);
    expect(reviewLines(flow).join(" ")).toMatch(/Reaches: api.example.com.*Can't be undone: mailer\/send_email/);
  });
  it("names the irreversible kinds", () => {
    for (const n of ["pay_invoice", "mailer/send", "social.post", "files/delete_all", "tracker/reset", "day/resetDay"]) expect(irreversible(n)).toBe(true);
    for (const n of ["tasks/add_task", "notes/log"]) expect(irreversible(n)).toBe(false);
  });
});

describe("approval", () => {
  it("one approval holds until the workflow changes; a rename doesn't count", () => {
    approve(flow);
    expect(held(flow)).toBe(false);
    expect(held({ ...flow, name: "Renamed", enabled: false })).toBe(false);
    expect(held({ ...flow, steps: [...flow.steps, { run: "bank/pay" }] })).toBe(true); // any change re-asks
    expect(fingerprint(flow)).toBe(fingerprint({ ...flow, name: "x" }));
  });
  it("one from outside starts held, and runs only after the person approves it", () => {
    approve({ id: "other" });
    const shared = { ...flow, id: "w2", from: "catalog" };
    expect(held(shared)).toBe(true);
    approve(shared);
    expect(held(shared)).toBe(false);
  });
  it("older workflows are adopted once, so nothing already set up stops", () => {
    expect(held(flow)).toBe(false); // no book yet
    adopt([flow]);
    expect(held(flow)).toBe(false);
    expect(held({ ...flow, id: "new" })).toBe(true); // arrived after: needs review
  });
  it("standing approval for irreversible steps is for that version, visible, and revocable", () => {
    approve(flow, true);
    expect(standing(flow)).toBe(true);
    expect(standings()).toEqual(["w1"]);
    expect(standing({ ...flow, steps: [{ run: "mailer/send_email", args: { to: "x" } }] })).toBe(false);
    revoke("w1");
    expect(standing(flow)).toBe(false);
    expect(held(flow)).toBe(true);
  });
});

describe("budgets", () => {
  it("stops a storm per workflow, and a loop by steps or time", () => {
    const k = { "flow:a": [3, 100] as [number, number] };
    expect([1, 2, 3, 4].map(() => allow(k, 1000))).toEqual([true, true, true, false]);
    expect(allow(k, 1000 + 61_000)).toBe(true); // a minute later
    const m = new Meter(2, 1000, 0);
    m.tick(1); m.tick(2);
    expect(() => m.tick(3)).toThrow(/more than 2 steps/);
    expect(() => new Meter(9, 1000, 0).tick(5000)).toThrow(/too long/);
  });
});

describe("webhooks", () => {
  const now = 1_000_000_000_000, secret = "s3cret";
  const text = (o: object) => JSON.stringify(o);
  it("accepts a signed fresh post once", () => {
    const post = text(signHook(secret, { title: "Shipped" }, now));
    expect(verifyHook(secret, post, now)).toEqual({ ok: true, body: { title: "Shipped" } });
    expect(verifyHook(secret, post, now + 1000)).toEqual({ ok: false, why: "replayed" });
  });
  it("refuses unsigned, forged, stale and oversize posts", () => {
    expect(verifyHook(secret, text({ title: "x" }), now)).toEqual({ ok: false, why: "not signed" });
    expect(verifyHook(secret, "plain words", now)).toEqual({ ok: false, why: "not signed" });
    expect(verifyHook(secret, text(signHook("other", { a: 1 }, now)), now)).toEqual({ ok: false, why: "bad signature" });
    expect(verifyHook(secret, text({ ...signHook(secret, { a: 1 }, now), a: 2 }), now)).toEqual({ ok: false, why: "bad signature" });
    expect(verifyHook(secret, text(signHook(secret, { b: 1 }, now - 600_000)), now)).toEqual({ ok: false, why: "too old" });
    expect(verifyHook(secret, "x".repeat(70_000), now)).toEqual({ ok: false, why: "too big" });
  });
});

it("a step still waiting stays in the inbox however many came after it", () => {
  const first = inbox.hold("a", "mail.send", { n: 0 });
  for (let n = 1; n <= 120; n++) inbox.reject(inbox.hold("a", "mail.send", { n }).id);
  expect(inbox.waiting().map((h) => h.id)).toEqual([first.id]);
  expect(inbox.all()).toHaveLength(101);
});
