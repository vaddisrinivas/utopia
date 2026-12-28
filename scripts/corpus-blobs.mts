// Writes the sync blob a release produces into test/corpus/blobs/<name>.json, so later builds are tested against it (test/corpus.test.ts).
//   npx tsx scripts/corpus-blobs.mts <tag or commit> [name]      (its code is read with git, not checked out)
// The same sync code and snapshot each time, so a file differs only in what that release wrote: the tag, the key derivation, the payload.
import { writeFileSync } from "node:fs";
import { engine } from "../test/support/released";

const [ref, name = ref] = process.argv.slice(2);
if (!ref) throw new Error("usage: npx tsx scripts/corpus-blobs.mts <tag or commit> [name]");
const CODE = "corp-us00-demo-0001", REV = 7;
const SNAPSHOT = { order: ["notes"], apps: { notes: { name: "Notes" } }, data: { notes: { title: "T", items: [{ id: 1, t: "a" }, { id: 2, t: "b" }] } }, grants: { notes: true } };

const { sync, crdt } = await engine(ref, ["sync", "crdt"]), s = sync.space2(CODE), payload = crdt.wire(crdt.seed(SNAPSHOT));
// ("v2": what 2.2 to 2.8.9 call content; since 2.8.10 anything true is)
const blob: string = sync.seal(s.key, payload, s.id, REV, "v2"), format = `ut${blob[5]}`;
writeFileSync(`test/corpus/blobs/${name}.json`, `${JSON.stringify({ tag: name, code: CODE, rev: REV, snapshot: SNAPSHOT, format, payload, blob }, null, 1)}\n`);
console.log(`${name}: ${format}, ${blob.length} chars`);
