import { describe, expect, it, vi } from "vitest";
vi.hoisted(() => { const m = new Map<string, string>(); Object.defineProperty(globalThis, "localStorage", { configurable: true, writable: true, value: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)), removeItem: (k: string) => void m.delete(k), clear: () => m.clear() } }); }); // the key ring is stored by device.ts, which package.ts pulls in
import { add, attest, create, follows, handOver, join, learn, notes, parentOf, phrase, publicOf, recover, reset, rotate, takeOver } from "@utopia/sync/identity";
import { newKey } from "@utopia/sync/devicekeys";
import { stolen } from "@utopia/spec/sign";
import { inviteLink, workspaces } from "@utopia/runtime/perms";
import { keygen } from "@utopia/spec/sign";

describe("identity", () => {
  it("makes profiles and child accounts the parent can attest", () => {
    let id = create("Sam");
    id = add(id, "Work", "work");
    id = add(id, "Kid", "kid", "me");
    expect(new Set(id.profiles.map((p) => publicOf(id, p.id))).size).toBe(3);
    const a = attest(id, "kid");
    expect(parentOf(a, publicOf(id, "me"))).toBe(publicOf(id, "me"));
    expect(parentOf({ ...a, name: "Eve" })).toBeNull();
    expect(() => attest(id, "work")).toThrow();
  });
  it("rotates keys and parents reset children; others follow", () => {
    let id = add(create("Sam"), "Kid", "kid", "me");
    const old = publicOf(id, "kid"), first = notes(id, "kid");
    const r = reset(id, "kid");
    id = r.id;
    const to = publicOf(id, "kid");
    expect(to).not.toBe(old);
    learn([...first, ...r.notes]);
    expect(follows(old, to)).toBe(true);
    expect(stolen(old)).toBe(true);
    expect(() => reset(id, "me")).toThrow();
    expect(rotate(id, "me").id.profiles[0].gen).toBe(1);
  });
  it("moves one profile to another device, root stays behind", () => {
    const id = add(create("Sam"), "Work", "work"), dev = newKey();
    const there = takeOver({ profiles: [] }, dev.secret, handOver(id, "work", dev.pub));
    expect(publicOf(there, "work")).toBe(publicOf(id, "work"));
    expect(there.root).toBeUndefined();
    expect(() => add(there, "x", "x")).toThrow();
    expect(() => phrase(there)).toThrow();
  });
  it("recovers every profile from the phrase alone", () => {
    const id = add(add(create("Sam"), "Work", "work"), "Kid", "kid", "work");
    const back = recover(phrase(id), [{ id: "me", name: "Sam" }, { id: "work", name: "Work" }, { id: "kid", name: "Kid", parent: "work" }]);
    for (const p of ["me", "work", "kid"]) expect(publicOf(back, p)).toBe(publicOf(id, p));
    expect(() => recover("nope", [])).toThrow();
  });
  it("joins a workspace by invite as a profile", () => {
    const m = new Map<string, string>();
    (globalThis as { localStorage: unknown }).localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
    const id = create("Sam"), owner = keygen();
    workspaces.set({ id: "w1", owner: owner.key, groups: { kids: ["data.*"] }, people: {}, devices: {} });
    expect(join(id, "me", inviteLink("w1", "kids", owner.secret))).toBe("");
    expect(workspaces.get("w1")!.people[publicOf(id, "me")]).toEqual(["kids"]);
  });
});
