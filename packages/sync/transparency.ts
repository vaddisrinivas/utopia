import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { canon } from "./sign";

// Transparency log for signed catalog indexes (H088): catalog/transparency.log, one JSON line per publish {at, sha256, prev}.
// `sha256` is over the index's canonical JSON; `prev` is the previous line's hash-of-line, so rewriting history breaks every later line.
// A client holding the log can tell whether the index it was served was ever published, and whether the log itself was rewritten.
export type Entry = { at: number; sha256: string; prev: string };
const hash = (s: string) => bytesToHex(sha256(utf8ToBytes(s)));
const indexHash = (index: unknown) => hash(canon(index));
const line = (e: Entry) => JSON.stringify(e);
const lineHash = (e: Entry) => hash(line(e));

const parseLog = (text: string): Entry[] => text.split("\n").filter(Boolean).map((l) => JSON.parse(l) as Entry);
/** The log text with this index appended. A repeat of the newest hash adds nothing (re-publishing the same index). */
export function append(text: string, index: unknown, at: number): string {
  const log = parseLog(text), sha = indexHash(index);
  if (log.at(-1)?.sha256 === sha) return text;
  return `${text}${text && !text.endsWith("\n") ? "\n" : ""}${line({ at, sha256: sha, prev: log.length ? lineHash(log.at(-1)!) : "" })}\n`;
}
/** Null when the chain holds, else what broke. */
export function brokenAt(text: string): string | null {
  const log = parseLog(text);
  for (let i = 0; i < log.length; i++) if (log[i].prev !== (i ? lineHash(log[i - 1]) : "")) return `entry ${i + 1} doesn't follow entry ${i}`;
  return null;
}
/** "ok" if the index is in an unbroken log, "missing" if the log doesn't list it, "broken" if the log was rewritten. */
export const inLog = (text: string, index: unknown): "ok" | "missing" | "broken" => (brokenAt(text) ? "broken" : parseLog(text).some((e) => e.sha256 === indexHash(index)) ? "ok" : "missing");
