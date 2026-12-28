// Moves the files that may be the only copy (media in your folder, backups) to the current key (ADR 0168). The library's own files move with the folder round.
// Order for one file: a checked copy under `.moving-<device>-<name>`, then the file itself, checked, then the copy goes. So wherever it stops, the file or a
// checked copy opens, and the next run goes on from there. Nothing here deletes a file that has not been read back and opened under the current key.
import { b64, unb64 } from "@utopia/util/bytes";
import { shaHex } from "@utopia/util/hash";
import { readJson, writeJson } from "@utopia/util/store";
import { UserError } from "@utopia/util/say";
import { tryParse } from "@utopia/util/json";
import { utf8ToBytes } from "@noble/hashes/utils.js";
import { sum, type Store } from "./folder";
import { binary, pack, unpack } from "./sealed";

const SIDE = /^\.moving-([0-9a-f]+)-(.+)$/, isBackup = (n: string) => /^utopia-backup-/.test(n);
type Did = { k: string; done: string[]; bad: string[] };
export type Reseal = {
  /** This device's id in the device list, and every id in it: a copy left by a device that is gone is cleared once the file itself is good. */
  me: string; devices: string[];
  /** Backups move only once a recovery key exists: until then the sync code may be all a person has. */
  backups: boolean;
  /** A backup's text with its own inner seal renewed; the same text when there is nothing to do. */
  renew?: (text: string) => string;
  /** Files at most in this run. */
  most?: number;
};

/** A media file is named by its bytes: with others in it, it was put there under a key that ended, and must not get the current one. */
const itself = (n: string, b: Uint8Array) => !binary(n) || n.includes(`-${sum(b)}.`);
/** `s` is the store as it is (not `sealedStore`), `keys` its keys, current first. `left`: files not looked at yet; `bad`: files no key opens, or that aren't what their name says, left as they are. */
export async function reseal(s: Store, keys: Uint8Array[], o: Reseal): Promise<{ moved: number; left: number; bad: string[] }> {
  const at = `utopia:reseal:${s.name}`, k = shaHex(utf8ToBytes(keys.map((x) => b64(x)).join() + (o.renew ? "+" : "")), 16), was = readJson<Did | null>(at, null);
  const did: Did = was?.k === k ? was : { k, done: [], bad: [] }, names = await s.list(), copies = names.filter((n) => SIDE.test(n));
  const of = (n: string) => copies.filter((c) => SIDE.exec(c)![2] === n), mine = (n: string) => binary(n) || (o.backups && isBackup(n));
  const seen = new Set([...did.done, ...did.bad]), begun = [...new Set(copies.map((c) => SIDE.exec(c)![2]))]; // what was begun comes first
  const todo = [...new Set([...begun, ...names.filter((n) => !seen.has(n))])].filter(mine);
  let moved = 0;
  for (const n of todo.slice(0, o.most ?? 5)) {
    const r = await move(s, keys, n, of(n), o);
    if (r === "moved") moved++;
    did[r === "bad" ? "bad" : "done"].push(n);
    writeJson(at, { ...did, done: [...new Set(did.done)], bad: [...new Set(did.bad)].filter((x) => r === "bad" || x !== n) });
  }
  return { moved, left: Math.max(0, todo.length - (o.most ?? 5)), bad: did.bad };
}

/** Android empties a file before it writes: cut short there, it has no seal left, and its copy is what counts. */
const torn = async (s: Store, n: string, copies: string[]) => copies.length > 0 && (binary(n) ? !itself(n, (await s.readBytes(n))!) : tryParse(await s.read(n), null) === null);
async function move(s: Store, keys: Uint8Array[], n: string, copies: string[], o: Reseal): Promise<"moved" | "good" | "bad"> {
  const get = (at: string) => (binary(n) ? s.readBytes(at) : s.read(at)), put = (at: string, b: Uint8Array) => (binary(n) ? s.writeBytes(at, b, "application/octet-stream") : s.write(at, new TextDecoder().decode(b)));
  const open = async (at: string): Promise<{ data: Uint8Array; at: number } | "plain" | null> => { const had = await get(at); try { return had == null ? null : (unpack(keys, n, had) ?? "plain"); } catch { return null; } };
  const renew = (b: Uint8Array) => (o.renew && isBackup(n) ? utf8ToBytes(o.renew(new TextDecoder().decode(b))) : b);
  const good = async (at: string, want: string) => { const x = await open(at); return !!x && x !== "plain" && x.at === 0 && b64(x.data) === want; };
  const mine = `.moving-${o.me}-${n}`;
  const clear = async () => { for (const c of copies) if (c === mine || !o.devices.includes(SIDE.exec(c)![1]!)) await s.remove(c); };
  const first = await open(n);
  if (first === "plain" && !(await torn(s, n, copies))) return "good"; // written readable on purpose, or by hand: not ours to seal here
  let is = first && first !== "plain" && itself(n, first.data) ? first : null;
  for (const c of copies) if (!is) { const x = await open(c); if (x && x !== "plain" && itself(n, x.data)) is = x; } // cut short while the file itself was written
  if (!is) return "bad";
  const next = renew(is.data), want = b64(next);
  if (await good(n, want)) return await clear(), "good";
  const sealed = pack(keys[0]!, n, unb64(want));
  for (const at of [mine, n]) {
    await put(at, sealed);
    if (!(await good(at, want))) throw new UserError("The folder {name} couldn't be read or saved. Try again.", { name: s.name });
  }
  copies = [...new Set([...copies, mine])];
  return await clear(), "moved";
}
