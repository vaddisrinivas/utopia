// Writes the sync blob a past release produces into test/corpus/blobs/<tag>.json, so every later build must still open it (test/corpus.test.ts).
//   npx tsx scripts/corpus-blobs.mts v2.2.0        (the current tree: `npx tsx scripts/corpus-blobs.mts HEAD`; a tag's code is read with git, not checked out)
// The same sync code and snapshot each time, so a file differs only in what that release wrote: the format tag, the key derivation, the payload shape.
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";

const tag = process.argv[2];
if (!tag) throw new Error("usage: npx tsx scripts/corpus-blobs.mts <tag|HEAD>");
const CODE = "corp-us00-demo-0001", REV = 7;
const SNAPSHOT = { order: ["notes"], apps: { notes: { name: "Notes" } }, data: { notes: { title: "T", items: [{ id: 1, t: "a" }, { id: 2, t: "b" }] } }, grants: { notes: true } };

const dir = `review/corpus-tmp/${tag}`; // inside the repo so node_modules resolves; review/ is ignored by git
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
execFileSync("sh", ["-c", `git archive ${tag === "legacy" ? "v1.3.0" : tag} src/utopia | tar -x -C ${dir}`]);
const sync = await import(`../${dir}/packages/runtime/session/sync.ts`), crdt = await import(`../${dir}/packages/runtime/session/crdt.ts`).catch(() => null);
const v1 = sync.space(CODE), v2 = sync.space2?.(CODE);
const store = crdt?.seed(SNAPSHOT);
const out = tag === "legacy" ? { format: "legacy", payload: SNAPSHOT, blob: sync.seal(v1.key, SNAPSHOT) } // before blobs carried a tag: nonce + ciphertext, no associated data
  : !crdt ? { format: "ut2", payload: SNAPSHOT, blob: sync.seal(v1.key, SNAPSHOT, v1.id, REV) } // snapshots under the v1 key
  : !v2 ? { format: "ut3", payload: crdt.wire(store), blob: sync.seal(v1.key, crdt.wire(store), v1.id, REV, true) } // CRDT content under the v1 key
  : { format: "ut4", payload: crdt.wire(store), blob: sync.seal(v2.key, crdt.wire(store), v2.id, REV, "v2") }; // under the Argon2id key
writeFileSync(`test/corpus/blobs/${tag === "HEAD" ? "current" : tag}.json`, `${JSON.stringify({ tag, code: CODE, rev: REV, snapshot: SNAPSHOT, ...out }, null, 1)}\n`);
rmSync(dir, { recursive: true, force: true });
console.log(`${tag}: ${out.format}, ${out.blob.length} chars`);
