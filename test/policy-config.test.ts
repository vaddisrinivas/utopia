// CFG1: policy@1 loader rules (ADR 0096 draft): signed, not rolled back, not expired; config may loosen to a ceiling, safety may only tighten.
import { describe, expect, it } from "vitest";
import { keygen, keyOf, sign } from "@utopia/spec/sign";
import { LIMITS } from "@utopia/spec/src/format";
import { accept, effective, FLOOR, policyProblem, CONFIG_CEIL, type PolicyDoc } from "@utopia/spec/src/policy";

const { secret } = keygen();
const key = keyOf(secret);
const doc = (o: Partial<PolicyDoc> = {}): PolicyDoc => ({ policy: 1, version: 2, ...o });
const now = 1_000;

describe("accept", () => {
  it("a signed file from the pinned key is applied", () => {
    const v = accept(sign(doc({ limits: { fileKB: 8192 } }), secret), { pinned: key, now });
    expect(v.ok && v.effective.limits.fileKB).toBe(8192);
  });
  it("a byte changed after signing is refused", () => {
    const s = sign(doc({ limits: { fileKB: 8192 } }), secret);
    const v = accept({ ...s, limits: { fileKB: 9999 } }, { pinned: key, now });
    expect(v).toEqual({ ok: false, why: "the policy's signature does not match its content" });
  });
  it("another key than the pinned one is refused", () => {
    expect(accept(sign(doc(), keygen().secret), { pinned: key, now }).ok).toBe(false);
  });
  it("unsigned is refused unless the build allows it", () => {
    expect(accept(doc(), { pinned: key, now }).ok).toBe(false);
    expect(accept(doc(), { allowUnsigned: true, now }).ok).toBe(true);
  });
  it("a lower version than the stored one is a rollback", () => {
    expect(accept(doc({ version: 1 }), { allowUnsigned: true, now, stored: 2 }).ok).toBe(false);
    expect(accept(doc({ version: 2 }), { allowUnsigned: true, now, stored: 2 }).ok).toBe(true);
  });
  it("an expired file is refused", () => {
    expect(accept(doc({ notAfter: now - 1 }), { allowUnsigned: true, now }).ok).toBe(false);
  });
  it("a higher major is not understood", () => {
    expect(accept({ policy: 2, version: 1 }, { allowUnsigned: true, now }).ok).toBe(false);
  });
});

describe("effective", () => {
  it("no policy is the compiled LIMITS", () => {
    expect(effective(null).limits).toMatchObject({ fileKB: LIMITS.fileKB, actions: LIMITS.actions, depth: LIMITS.depth });
  });
  it("a safety limit can only be tightened: 99 clamps to the floor with one note", () => {
    const e = effective(doc({ tighten: { depth: 99, scriptMs: 500 } }));
    expect(e.limits.depth).toBe(FLOOR.depth);
    expect(e.limits.scriptMs).toBe(500);
    expect(e.notes).toHaveLength(1);
  });
  it("config values stop at their ceiling", () => {
    const e = effective(doc({ limits: { actions: CONFIG_CEIL.actions + 1 } }));
    expect(e.limits.actions).toBe(CONFIG_CEIL.actions);
    expect(e.notes).toHaveLength(1);
  });
});

describe("policyProblem: the schema has no field that can raise a floor", () => {
  it("every safety key is refused under limits", () => {
    for (const k of Object.keys(FLOOR)) expect(policyProblem(doc({ limits: { [k]: 1 } as never }))).toMatch(/can only be tightened/);
  });
  it("unknown keys and non-integers are refused", () => {
    expect(policyProblem(doc({ limits: { nope: 1 } as never }))).toMatch(/not a setting/);
    expect(policyProblem(doc({ limits: { fileKB: 1.5 } }))).toMatch(/whole number/);
  });
});
