// @no-shell
// Crashes and hangs the fuzzer (test/fuzz.test.ts) found in crafted files, kept as plain cases: SECURITY.md counts each as a vulnerability.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { check, parsePackage } from "@utopia/runtime/package";
import { rev } from "@utopia/spec/sign";

const notes = () => JSON.parse(readFileSync("apps/notes.utopia.json", "utf8"));
const with_ = (patch: (p: any) => void) => { const p = notes(); patch(p); return p; };

describe("check() refuses a crafted file, it does not throw", () => {
  it("permissions that are an object, not a list", () => {
    const p = with_((x) => (x.utopia.permissions = { "@call": "", args: [] }));
    expect(check(p).length).toBeGreaterThan(0);
    expect(() => parsePackage(p)).toThrow();
  });
  it("a surface id that is an object with its own toString", () => {
    const p = with_((x) => x.messages.push({ updateComponents: { surfaceId: { toString: 1 }, components: [{ id: "root", component: "Text", text: "x" }] } }));
    expect(() => check(p)).not.toThrow();
    expect(check(p).length).toBeGreaterThan(0);
  });
  it("a component id that is an object with its own toString", () => {
    const p = with_((x) => x.messages.push({ updateComponents: { surfaceId: "main", components: [{ id: { toString: 1 }, component: "Text", text: "x" }] } }));
    expect(() => check(p)).not.toThrow();
  });
  it("data nested 5,000 levels deep (it passed check(), then overflowed the stack in rev() and signing)", () => {
    const p = with_((x) => { let v: unknown = 1; for (let i = 0; i < 5000; i++) v = { a: v }; x.utopia.data = v; });
    expect(check(p)).toEqual([expect.stringMatching(/nested more than 64 levels/)]);
    expect(() => rev(notes())).not.toThrow(); // and an ordinary file is still hashed
  });
  it("still accepts the file it was made from", () => expect(check(notes())).toEqual([]));
});
