// ADR 0066: the files adapter's `Fs` on expo-file-system (phones): paths are kept under one root directory.
import type { Fs } from "./files";

/** The slice of expo-file-system's `File` / `Directory` classes used here (pass the module: `expoFs(await import("expo-file-system"), root)`). */
type XFile = { exists: boolean; bytes(): Promise<Uint8Array>; write(b: Uint8Array): void; create(o?: { intermediates?: boolean; overwrite?: boolean }): void; delete(): void };
type XDir = { exists: boolean; create(o?: { intermediates?: boolean; idempotent?: boolean }): void; list(): { name: string }[] };
export type Expo = { File: new (...uris: string[]) => XFile; Directory: new (...uris: string[]) => XDir };

/** `root` is a directory URI (e.g. `Paths.document.uri + "utopia/"`). Reads of a missing file give undefined; writes make folders as needed. */
export function expoFs(x: Expo, root: string): Fs {
  const at = (p: string) => p.split("/").filter(Boolean);
  const dirOf = (p: string) => new x.Directory(root, ...at(p));
  return {
    read: async (p) => { const f = new x.File(root, ...at(p)); return f.exists ? new Uint8Array(await f.bytes()) : undefined; },
    write: async (p, b) => {
      const parts = at(p), f = new x.File(root, ...parts);
      if (parts.length > 1) new x.Directory(root, ...parts.slice(0, -1)).create({ intermediates: true, idempotent: true });
      f.create({ intermediates: true, overwrite: true });
      f.write(b);
    },
    remove: async (p) => { const f = new x.File(root, ...at(p)); if (f.exists) f.delete(); },
    list: async (d) => { const dir = dirOf(d); return dir.exists ? dir.list().map((e) => e.name) : []; },
  };
}
