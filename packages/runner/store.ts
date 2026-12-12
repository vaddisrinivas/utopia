// A file-backed localStorage for the headless host. The device code keeps everything in globalThis.localStorage (storage.ts);
// on a phone that's expo-sqlite, in a browser IndexedDB. On the Pi there's neither, so this is a plain JSON file with the same
// synchronous getItem / setItem / removeItem the device expects. One runner owns the file, so no locking is needed. A save writes a new file and renames it over the
// old one, so a crash never leaves half a file; a file that can't be read is kept as <file>.corrupt, never overwritten.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** A Storage-shaped view over an in-memory map that writes through to `path` on every change. */
export function fileStore(path: string, io = { read: (p: string) => readFileSync(p, "utf8"), write: (p: string, s: string) => (mkdirSync(dirname(p), { recursive: true }), writeFileSync(`${p}.tmp`, s), renameSync(`${p}.tmp`, p)) }): Storage {
  let map = new Map<string, string>(), raw: string | undefined;
  try { raw = io.read(path); } catch { /* no file yet: start empty */ }
  if (raw !== undefined) {
    try { map = new Map(Object.entries(JSON.parse(raw) as Record<string, string>)); } catch { io.write(`${path}.corrupt`, raw); } // unreadable: keep a copy before the next save replaces it
  }
  const flush = () => io.write(path, JSON.stringify(Object.fromEntries(map)));
  const keys = () => [...map.keys()];
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void (map.set(k, String(v)), flush()),
    removeItem: (k) => void (map.delete(k), flush()),
    clear: () => void (map.clear(), flush()),
    key: (i) => keys()[i] ?? null,
    get length() {
      return map.size;
    },
  } satisfies Storage;
}
