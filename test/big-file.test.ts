// A ZIP written and read one entry at a time (ADR 0180): any unzip tool opens it, and one that another tool packed again is read too.
import { strToU8, unzipSync, zipSync } from "fflate";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { sum } from "@utopia/sync/folder";

const at = vi.hoisted(() => ({ os: "web", disk: new Map<string, Uint8Array>(), open: 0, most: 0 }));
vi.mock("react-native", async (orig) => ({ ...(await orig<object>()), Platform: { get OS() { return at.os; } } }));
vi.mock("expo-crypto", () => ({ CryptoDigestAlgorithm: { SHA256: "SHA-256" }, digest: (a: string, b: Uint8Array<ArrayBuffer>) => crypto.subtle.digest(a, b) }));
vi.mock("expo-document-picker", () => ({ getDocumentAsync: async () => ({ canceled: false, assets: [{ uri: "/cache/a.zip" }] }) }));
vi.mock("expo-file-system", () => {
  class File {
    uri: string; constructor(...p: string[]) { this.uri = p.join("/"); }
    get size() { return at.disk.get(this.uri)!.length; }
    create() { at.disk.set(this.uri, new Uint8Array()); } delete() { at.disk.delete(this.uri); }
    open() { at.open++; const h = { offset: 0, close: () => void at.open--, readBytes: (n: number) => { at.most = Math.max(at.most, n); return at.disk.get(this.uri)!.slice(h.offset, h.offset + n); }, writeBytes: (b: Uint8Array) => { const was = at.disk.get(this.uri)!, now = new Uint8Array(was.length + b.length); now.set(was); now.set(b, was.length); at.disk.set(this.uri, now); } }; return h; }
  }
  return { File, Paths: { cache: "/cache" } };
});
const { bigOf, hashOf, pickBig, writer, zipList, zipTo } = await import("../src/shell/bigFile");
const files = { "a.jpg": strToU8("a photo"), "é.m4a": new Uint8Array(70_000).fill(7), "empty.bin": new Uint8Array() };
const write = async () => { const z = zipTo(writer("a.zip")); for (const [n, b] of Object.entries(files)) await z.add(n, b); return z.end(); };
const read = async (f: Parameters<typeof zipList>[0]) => Object.fromEntries(await Promise.all((await zipList(f)).map(async (e) => [e.name, await e.get()] as const)));
beforeEach(() => { at.os = "web"; at.disk.clear(); at.most = 0; });

describe("a ZIP, entry by entry", () => {
  it("in a browser: fflate opens what is written, and it is read back", async () => {
    const b = await write(); expect(unzipSync(new Uint8Array(await b.arrayBuffer()))).toEqual(files); expect(await read(bigOf(b))).toEqual(files);
  });
  it("on a phone: from and to a file, never read whole, and closed again", async () => {
    at.os = "ios"; await write(); expect(unzipSync(at.disk.get("/cache/a.zip")!)).toEqual(files);
    expect(await read((await pickBig([]))!)).toEqual(files); expect([at.open, at.most < at.disk.get("/cache/a.zip")!.length]).toEqual([0, true]);
    const w = writer("b.zip"); await w.add(strToU8("half")); w.drop(); expect([at.open, at.disk.has("/cache/b.zip")]).toEqual([0, false]);
  });
  it("reads one packed smaller by another tool, and refuses one that was cut short", async () => {
    const z = zipSync(files, { level: 9 }); expect(await read(bigOf(new Blob([z as Uint8Array<ArrayBuffer>])))).toEqual(files);
    await expect(zipList(bigOf(new Blob([z.slice(0, -30)])))).rejects.toThrow();
  });
  it("the device's own hash is the one in a file's name", async () => { expect(await hashOf(files["a.jpg"])).toBe(sum(files["a.jpg"])); });
});
