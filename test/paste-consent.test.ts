// Reading the clipboard is a permission: an app that does it asks once, like for any other, without naming it in its file.
import { describe, expect, it } from "vitest";
import "@utopia/native/legacy";
import { asksAny, permsAsked, extraAsks, gate, type UtopiaMeta } from "@utopia/runtime/package";
import { checkNative, perms, switchable } from "@utopia/runtime/perms";

const store = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } });

const paster = { id: "p", actions: { get: [{ native: "paste", into: "/t" }] } } as unknown as UtopiaMeta;
const plain = { id: "q", actions: { put: [{ native: "clipboard", args: "x" }] } } as unknown as UtopiaMeta;

describe("paste needs a permission", () => {
  it("an app that pastes asks for it, though its file declares nothing", () => {
    expect(permsAsked(paster)).toEqual(["paste"]);
    expect(asksAny(paster)).toBe(true);
    expect(permsAsked(plain)).toEqual([]);
    expect(asksAny(plain)).toBe(false);
  });
  it("keeps running for apps that never declared it", () => expect(gate(paster, "paste", undefined)).toBeNull());
  it("is refused to an app whose file doesn't show it, so nobody was asked", () => expect(gate(plain, "paste", undefined)).toBe("needs a permission: paste"));
  it("can be switched off in Settings", () => {
    expect(switchable(permsAsked(paster))).toEqual(["paste"]);
    perms.allow("p", "paste", false);
    expect(checkNative("p", "paste")).toMatch(/may not use paste/);
    perms.allow("p", "paste", true);
    expect(checkNative("p", "paste")).toBeNull();
  });
  it("an update that starts pasting asks again", () => expect(extraAsks(plain, paster).permissions).toEqual(["paste"]));
});
