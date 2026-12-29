// A file-backed localStorage for the headless host. The device code keeps everything in globalThis.localStorage (storage.ts);
// on a phone that's expo-sqlite, in a browser IndexedDB. On the Pi there's neither, so this is a plain JSON file with the same synchronous getItem / setItem / removeItem.
// The runner, the MCP server and the CLI may share it: a change is made under <file>.lock to what the file holds then, a read sees the others' changes. A save writes a new file and renames
// it over the old one, so a crash never leaves half a file; a file that can't be read is kept as <file>.corrupt, never overwritten.
import { closeSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

type Io = { read: (p: string) => string; write: (p: string, s: string) => void; stamp?: (p: string) => string; lock?: (p: string, go: () => void) => void };
const STALE = 10_000; // a save takes milliseconds: an older lock was left by a process that died
const age = (p: string) => { try { return Math.abs(Date.now() - statSync(p).mtimeMs); } catch { return 0; } }; // dated ahead: the clock was set back
const missing = (e: unknown) => { if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e; return ""; }; // any other failure stops the save: it would be made on top of old data
const disk: Io = {
  read: (p) => readFileSync(p, "utf8"),
  write: (p, s) => (mkdirSync(dirname(p), { recursive: true }), writeFileSync(`${p}.tmp`, s, { mode: 0o600 }), renameSync(`${p}.tmp`, p)),
  stamp: (p) => { try { const s = statSync(p, { bigint: true }); return `${s.ino} ${s.mtimeNs} ${s.size}`; } catch (e) { return missing(e); } },
  lock: (p, go) => {
    const at = `${p}.lock`;
    mkdirSync(dirname(p), { recursive: true });
    for (;;) {
      try { closeSync(openSync(at, "wx")); break; } catch (e) { if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e; }
      if (age(at) > STALE) rmSync(at, { force: true }); else Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
    }
    try { go(); } finally { rmSync(at, { force: true }); }
  },
};

/** A Storage-shaped view over an in-memory map that writes through to `path` on every change. */
export function fileStore(path: string, io: Io = disk): Storage {
  let map = new Map<string, string>(), seen: string | undefined;
  const now = () => {
    const at = io.stamp?.(path) ?? "";
    if (at === seen) return map;
    let raw = "";
    try { raw = io.read(path); } catch (e) { missing(e); }
    seen = at;
    if (!raw) return map; // no file: what is held here
    try { map = new Map(Object.entries(JSON.parse(raw) as Record<string, string>)); } catch { io.write(`${path}.corrupt`, raw); } // unreadable: keep a copy before the next save replaces it
    return map;
  };
  const change = (f: (m: Map<string, string>) => void) => (io.lock ?? ((_p, go) => go()))(path, () => { f(now()); io.write(path, JSON.stringify(Object.fromEntries(map))); seen = io.stamp?.(path) ?? ""; });
  now();
  return {
    getItem: (k) => now().get(k) ?? null,
    setItem: (k, v) => change((m) => m.set(k, String(v))),
    removeItem: (k) => change((m) => m.delete(k)),
    clear: () => change((m) => m.clear()),
    key: (i) => [...now().keys()][i] ?? null,
    get length() {
      return now().size;
    },
  } satisfies Storage;
}
