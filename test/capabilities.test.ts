// L1: a plugin reaches the host only through registered, typed, permission-checked capabilities, and never widens on its own.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { call, clear, manifestProblems, offer, offered, widens, type Manifest } from "../src/utopia/capabilities";
import { setPolicy } from "../src/utopia/policy";

beforeEach(() => {
  const ls = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => void ls.set(k, v), removeItem: (k: string) => void ls.delete(k) });
  clear();
  offer({ id: "files.save", perm: "files", args: z.object({ name: z.string().min(1), text: z.string() }), run: ({ name }) => `saved ${name}` });
  offer({ id: "text.count", perm: null, args: z.object({ text: z.string() }), run: ({ text }) => text.length });
});
const m = (capabilities: string[]): Manifest => ({ id: "pdf-tools", version: "1.0.0", capabilities });

describe("capabilities", () => {
  it("a capability is offered once and listed", () => {
    expect(offered()).toEqual(["files.save", "text.count"]);
    expect(() => offer({ id: "text.count", perm: null, args: z.object({}), run: () => 0 })).toThrow(/already offered/);
  });
  it("a manifest names only offered capabilities and carries nothing else", () => {
    expect(manifestProblems(m(["files.save"]))).toEqual([]);
    expect(manifestProblems(m(["net.raw"]))[0]).toMatch(/doesn't offer net.raw/);
    expect(manifestProblems({ ...m([]), script: "alert(1)" })[0]).toMatch(/script: not part/);
    expect(manifestProblems({ id: "X", version: "1", capabilities: "all" }).length).toBe(3);
  });
  it("a call needs the manifest, the person's OK, the permission and valid arguments", async () => {
    const ok = { name: "a.txt", text: "x" };
    await expect(call(m(["text.count"]), ["files.save"], ["files"], "files.save", ok)).rejects.toThrow(/doesn't list/);
    await expect(call(m(["files.save"]), [], ["files"], "files.save", ok)).rejects.toThrow(/needs your OK/);
    await expect(call(m(["files.save"]), ["files.save"], [], "files.save", ok)).rejects.toThrow(/needs the files permission/);
    await expect(call(m(["files.save"]), ["files.save"], ["files"], "files.save", { name: "" })).rejects.toThrow(/name/);
    await expect(call(m(["files.save"]), ["files.save"], ["files"], "files.save", ok)).resolves.toBe("saved a.txt");
    await expect(call(m(["text.count"]), ["text.count"], [], "text.count", { text: "abc" })).resolves.toBe(3);
    await expect(call(m(["x"]), ["x"], [], "x", {})).rejects.toThrow(/no capability/);
  });
  it("the administrator's policy overrides a held permission", async () => {
    setPolicy({ deny: ["files"] });
    await expect(call(m(["files.save"]), ["files.save"], ["files"], "files.save", { name: "a", text: "" })).rejects.toThrow(/administrator/);
  });
  it("an update that lists more is off for the new ones until agreed", () => {
    expect(widens(["files.save"], m(["files.save", "text.count"]))).toEqual(["text.count"]);
    expect(widens(["files.save", "text.count"], m(["files.save"]))).toEqual([]);
  });
});
