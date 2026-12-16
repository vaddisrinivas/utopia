// ADR 0066: files backend: docs as JSON files, blobs content-addressed by sha-256. `Fs` is whatever the platform has (expo-file-system, Node, OPFS).
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import type { Doc } from "../../../spec/v3/storage";
import { Base } from "./base";

export type Fs = { read(path: string): Promise<Uint8Array | undefined>; write(path: string, b: Uint8Array): Promise<void>; remove(path: string): Promise<void>; list(dir: string): Promise<string[]> };
export const memoryFs = (): Fs => {
  const f = new Map<string, Uint8Array>();
  return { read: async (p) => f.get(p), write: async (p, b) => void f.set(p, b), remove: async (p) => void f.delete(p), list: async (d) => [...f.keys()].filter((k) => k.startsWith(d + "/")).map((k) => k.slice(d.length + 1)) };
};
const enc = new TextEncoder(), dec = new TextDecoder(), e = encodeURIComponent;

class Files extends Base {
  readonly backend = "files" as const;
  constructor(private fs: Fs) { super(); }
  protected read = async (c: string, id: string) => { const b = await this.fs.read(`docs/${e(c)}/${e(id)}.json`); return b ? (JSON.parse(dec.decode(b)) as Doc) : undefined; };
  protected write = (c: string, d: Doc) => this.fs.write(`docs/${e(c)}/${e(d.id)}.json`, enc.encode(JSON.stringify(d)));
  protected remove = (c: string, id: string) => this.fs.remove(`docs/${e(c)}/${e(id)}.json`);
  protected all = async (c: string) => (await Promise.all((await this.fs.list(`docs/${e(c)}`)).filter((n) => n.endsWith(".json")).map((n) => this.read(c, decodeURIComponent(n.slice(0, -5)))))).filter((d): d is Doc => !!d);
  writeFile = async (bytes: Uint8Array) => { const ref = bytesToHex(sha256(bytes)); await this.fs.write(`blobs/${ref}`, bytes); return ref; };
  readFile = async (ref: string, range?: [number, number]) => {
    const b = await this.fs.read(`blobs/${ref.replace(/[^0-9a-f]/g, "")}`);
    if (!b) throw new Error("That file isn't here.");
    return range ? b.slice(range[0], range[1]) : b;
  };
  close = async () => {};
}
export const filesAdapter = (fs: Fs = memoryFs()) => new Files(fs);
